const express = require('express');
const multer = require('multer');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const dns = require('dns').promises;
const net = require('net');
const crypto = require('crypto');
const os = require('os');
const { spawn, execFile } = require('child_process');

const ROOT = __dirname;
const gifsicleExport = require('gifsicle');
const GIFSICLE_BIN = process.env.GIFSICLE_PATH || gifsicleExport.default || gifsicleExport;
const UPLOAD_ROOT = path.join(ROOT, 'data', 'uploads');
const EXPORT_ROOT = path.join(ROOT, 'data', 'exports');
const PORT = Number(process.env.PORT || 4173);

fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
fs.mkdirSync(EXPORT_ROOT, { recursive: true });

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('Permissions-Policy', 'web-share=*, clipboard-write=(self)');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(ROOT, 'public'), {
  maxAge: '1h',
  setHeaders(res, filePath) {
    if (filePath.endsWith('.ttf') || filePath.endsWith('.woff2')) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
  }
}));

const mediaStore = new Map();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 450 }
});

const MIME_BY_EXT = {
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.webP': 'image/webp',
  '.webp': 'image/webp'
};

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const p = ip.split('.').map(Number);
    return p[0] === 10 || p[0] === 127 || (p[0] === 169 && p[1] === 254) ||
      (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) ||
      p[0] === 0 || p[0] >= 224;
  }
  if (net.isIPv6(ip)) {
    const low = ip.toLowerCase();
    return low === '::1' || low.startsWith('fc') || low.startsWith('fd') ||
      low.startsWith('fe80') || low.startsWith('::ffff:127.') || low.startsWith('::ffff:10.') ||
      low.startsWith('::ffff:192.168.');
  }
  return true;
}

async function assertPublicUrl(rawUrl) {
  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    throw new Error('لینک واردشده معتبر نیست. آدرس کامل و شروع‌شده با https:// را وارد کنید.');
  }
  if (!['http:', 'https:'].includes(u.protocol)) {
    throw new Error('فقط لینک‌های http و https پشتیبانی می‌شوند.');
  }
  if (u.username || u.password) throw new Error('لینک نباید شامل نام کاربری یا رمز باشد.');
  const host = u.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('آدرس‌های داخلی و محلی پشتیبانی نمی‌شوند.');
  }
  const addresses = await dns.lookup(host, { all: true });
  if (!addresses.length || addresses.some(a => isPrivateIp(a.address))) {
    throw new Error('این دامنه به شبکه داخلی اشاره دارد و قابل دریافت نیست.');
  }
  return u;
}

async function safeFetch(rawUrl, options = {}, redirectsLeft = 5) {
  let current = rawUrl;
  for (let i = 0; i <= redirectsLeft; i++) {
    await assertPublicUrl(current);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch(current, {
        ...options,
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
          ...(options.headers || {})
        }
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) return res;
        current = new URL(loc, current).toString();
        continue;
      }
      return res;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('تعداد تغییر مسیر لینک بیش از حد مجاز است.');
}

function runProcess(cmd, args, timeoutMs = 180000) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch {}
      reject(new Error('زمان پردازش به پایان رسید (Timeout).'));
    }, timeoutMs);
    child.stdout.on('data', d => { stdout += d.toString(); });
    child.stderr.on('data', d => { stderr += d.toString(); });
    child.on('error', err => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else {
        const err = new Error(stderr.slice(-3500) || `Process exited with code ${code}`);
        err.code = code;
        reject(err);
      }
    });
  });
}

async function probeMedia(filePath) {
  const ffprobe = process.env.FFPROBE_PATH || 'ffprobe';
  try {
    const { stdout } = await new Promise((resolve, reject) => {
      execFile(ffprobe, [
        '-v', 'error', '-show_entries',
        'format=duration,format_name:stream=codec_type,codec_name,width,height,r_frame_rate',
        '-of', 'json', filePath
      ], { windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) reject(err); else resolve({ stdout });
      });
    });
    const data = JSON.parse(stdout);
    const video = (data.streams || []).find(s => s.codec_type === 'video') || {};
    let fps = 15;
    if (video.r_frame_rate && video.r_frame_rate.includes('/')) {
      const [a, b] = video.r_frame_rate.split('/').map(Number);
      if (b) fps = Math.min(60, Math.max(1, Math.round(a / b)));
    }
    return {
      width: video.width || 0,
      height: video.height || 0,
      duration: Number(data.format?.duration || 0),
      fps,
      codec: video.codec_name || '',
      format: data.format?.format_name || ''
    };
  } catch {
    return { width: 0, height: 0, duration: 0, fps: 15, codec: '', format: '' };
  }
}

function decodeHtmlEntities(str) {
  return str.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

function extractCandidateFromHtml(html, baseUrl) {
  const patterns = [
    /<meta[^>]+property=["']og:video:secure_url["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+property=["']og:video["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video["']/i,
    /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m && m[1]) return new URL(decodeHtmlEntities(m[1]), baseUrl).toString();
  }
  return null;
}

function extractRedditMediaUrls(json) {
  const urls = [];
  const visit = node => {
    if (!node || typeof node !== 'object') return;
    if (node.media_metadata && typeof node.media_metadata === 'object') {
      for (const item of Object.values(node.media_metadata)) {
        if (item?.s?.u) urls.push(decodeHtmlEntities(item.s.u));
        else if (item?.s?.gif) urls.push(decodeHtmlEntities(item.s.gif));
      }
    }
    const d = node.data || node;
    const redditVideo = d.secure_media?.reddit_video || d.media?.reddit_video;
    if (redditVideo?.fallback_url) urls.unshift(decodeHtmlEntities(redditVideo.fallback_url));
    const gifVariant = d.preview?.images?.[0]?.variants?.gif?.source?.url;
    if (gifVariant) urls.unshift(decodeHtmlEntities(gifVariant));
    const mp4Variant = d.preview?.images?.[0]?.variants?.mp4?.source?.url;
    if (mp4Variant) urls.push(decodeHtmlEntities(mp4Variant));
    if (typeof d.url_overridden_by_dest === 'string' && /\.(gif|mp4|webm)(\?|$)/i.test(d.url_overridden_by_dest)) {
      urls.unshift(decodeHtmlEntities(d.url_overridden_by_dest));
    }
    if (Array.isArray(node)) node.forEach(visit);
    else Object.values(node).forEach(v => {
      if (v && typeof v === 'object') visit(v);
    });
  };
  visit(json);
  return [...new Set(urls)];
}

async function downloadToFile(url, dest, maxBytes = 160 * 1024 * 1024) {
  const res = await safeFetch(url);
  if (!res.ok) throw new Error(`دانلود فایل با خطای HTTP ${res.status} مواجه شد.`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len > maxBytes) throw new Error('حجم فایل از حد مجاز (۱۶۰ مگابایت) بیشتر است.');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error('حجم فایل از حد مجاز بیشتر است.');
  await fsp.writeFile(dest, buf);
  return { size: buf.length, contentType: res.headers.get('content-type') || '' };
}

function guessExt(filePath, contentType = '') {
  const ext = path.extname(filePath).toLowerCase();
  if (MIME_BY_EXT[ext] && ext !== '.webP') return ext;
  if (contentType.includes('gif')) return '.gif';
  if (contentType.includes('webm')) return '.webm';
  if (contentType.includes('mp4')) return '.mp4';
  if (contentType.includes('webp')) return '.webp';
  return '.mp4';
}

async function downloadDirectIfObvious(url, dir) {
  const u = new URL(url);
  const looksMedia = /\.(gif|mp4|webm|mov|webp)(\?|$)/i.test(u.pathname);
  if (!looksMedia) return null;
  const filePath = path.join(dir, 'source' + guessExt(u.pathname));
  const { contentType } = await downloadToFile(url, filePath);
  const realExt = guessExt(filePath, contentType);
  const finalPath = filePath.replace(/\.[^.]+$/, realExt);
  if (finalPath !== filePath) await fsp.rename(filePath, finalPath);
  return finalPath;
}

async function downloadWithYtDlp(url, dir) {
  const venvPy = process.platform === 'win32'
    ? path.join(ROOT, '.venv', 'Scripts', 'python.exe')
    : path.join(ROOT, '.venv', 'bin', 'python');
  const pythonCmd = fs.existsSync(venvPy) ? venvPy : 'python';
  const outTemplate = path.join(dir, 'source.%(ext)s');
  const args = [
    '-m', 'yt_dlp',
    '--no-playlist',
    '--no-warnings',
    '--restrict-filenames',
    '--max-filesize', '160M',
    '--socket-timeout', '25',
    '--retries', '2',
    '--fragment-retries', '2',
    '--format', 'best[ext=mp4]/best',
    '--merge-output-format', 'mp4',
    '--output', outTemplate,
    url
  ];
  await runProcess(pythonCmd, args, 170000);
  const files = await fsp.readdir(dir);
  const mediaFile = files.find(f => /^source\.(mp4|webm|mkv|mov|gif|webp)$/i.test(f));
  if (!mediaFile) throw new Error('فایل رسانه‌ای از لینک استخراج نشد.');
  return path.join(dir, mediaFile);
}

async function downloadFallback(url, dir) {
  const u = new URL(url);
  const candidates = [];
  if (/(^|\.)reddit\.com$/i.test(u.hostname) || /(^|\.)redd\.it$/i.test(u.hostname)) {
    const cleanPath = u.pathname.replace(/\/$/, '');
    if (cleanPath && !cleanPath.endsWith('.json')) {
      const jsonUrl = `${u.origin}${cleanPath}.json?raw_json=1`;
      try {
        const r = await safeFetch(jsonUrl, { headers: { Accept: 'application/json' } });
        if (r.ok) candidates.push(...extractRedditMediaUrls(await r.json()));
      } catch {}
    }
  }
  try {
    const r = await safeFetch(url);
    const type = r.headers.get('content-type') || '';
    if (type.includes('text/html') && r.ok) {
      const html = await r.text();
      const candidate = extractCandidateFromHtml(html.slice(0, 600000), url);
      if (candidate) candidates.unshift(candidate);
    }
  } catch {}

  let lastError = null;
  for (const candidate of candidates.slice(0, 4)) {
    try {
      const tempPath = path.join(dir, `candidate_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      const { contentType } = await downloadToFile(candidate, tempPath);
      const ext = guessExt(candidate, contentType);
      const finalPath = tempPath + ext;
      await fsp.rename(tempPath, finalPath);
      return finalPath;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('رسانه قابل دانلودی در صفحه پیدا نشد.');
}

app.post('/api/import-url', async (req, res) => {
  const url = String(req.body?.url || '').trim();
  if (!url) return res.status(400).json({ error: 'لطفاً لینک پست یا فایل را وارد کنید.' });
  const id = crypto.randomUUID();
  const dir = path.join(UPLOAD_ROOT, id);
  await fsp.mkdir(dir, { recursive: true });

  try {
    await assertPublicUrl(url);
    let filePath = null;
    let method = 'yt-dlp';
    try {
      filePath = await downloadDirectIfObvious(url, dir);
      if (filePath) method = 'direct';
    } catch (directErr) {
      // Generic extractor handles signed or redirected direct URLs better.
    }

    if (!filePath) {
      try {
        filePath = await downloadWithYtDlp(url, dir);
      } catch (ytErr) {
        method = 'fallback';
        try {
          filePath = await downloadFallback(url, dir);
        } catch (fbErr) {
          const raw = String(ytErr.message || '');
          let friendly = 'دریافت از این لینک ممکن نشد. مطمئن شوید پست عمومی است و لینک مستقیم پست (نه صفحه اصلی شبکه) است.';
          if (/login|cookies|sign in|authentication/i.test(raw)) {
            friendly = 'این شبکه برای دسترسی به پست نیاز به ورود حساب دارد. لینک فایل مستقیم (mp4/gif) را بدهید یا ویدئو را ذخیره و آپلود کنید.';
          } else if (/private|not available|removed|deleted|404/i.test(raw)) {
            friendly = 'پست خصوصی، حذف‌شده یا در دسترس نیست. لطفاً لینک یک پست عمومی دیگر را امتحان کنید.';
          } else if (/unsupported url/i.test(raw)) {
            friendly = 'این نوع لینک توسط استخراج‌کننده خودکار پشتیبانی نمی‌شود. لینک مستقیم فایل GIF/MP4 را وارد کنید یا فایل را آپلود کنید.';
          }
          return res.status(422).json({ error: friendly, detail: raw.split('\n').filter(Boolean).slice(-3).join(' | ').slice(0, 450) });
        }
      }
    }

    const ext = guessExt(filePath);
    if (path.extname(filePath).toLowerCase() !== ext) {
      const renamed = filePath.slice(0, -path.extname(filePath).length) + ext;
      await fsp.rename(filePath, renamed);
      filePath = renamed;
    }
    const stat = await fsp.stat(filePath);
    const probe = await probeMedia(filePath);
    const isGif = probe.format ? probe.format.includes('gif') : ext === '.gif';
    const finalExt = isGif ? '.gif' : ext;
    mediaStore.set(id, {
      id,
      filePath,
      ext: finalExt,
      mime: isGif ? 'image/gif' : (MIME_BY_EXT[finalExt] || 'video/mp4'),
      name: (() => { try { return decodeURIComponent(new URL(url).pathname.split('/').pop() || 'social-media'); } catch { return 'social-media'; } })(),
      sourceUrl: url,
      size: stat.size,
      probe,
      isGif,
      method,
      createdAt: Date.now()
    });
    res.json({
      id,
      url: `/api/media/${id}`,
      name: mediaStore.get(id).name,
      sourceUrl: url,
      size: stat.size,
      probe,
      isGif,
      method
    });
  } catch (err) {
    res.status(400).json({ error: err.message || 'خطای غیرمنتظره هنگام دریافت لینک.' });
  }
});

app.get('/api/media/:id', async (req, res) => {
  const item = mediaStore.get(req.params.id);
  if (!item) return res.status(404).end('Media expired or not found');
  try {
    await fsp.access(item.filePath, fs.constants.R_OK);
    res.setHeader('Content-Type', item.mime);
    res.sendFile(path.resolve(item.filePath));
  } catch {
    res.status(404).end('File missing');
  }
});

function evenDim(v) {
  const n = Math.max(2, Math.round(v));
  return n % 2 === 0 ? n : n - 1;
}

function runFfmpeg(args, timeoutMs = 300000) {
  const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
  return runProcess(ffmpeg, args, timeoutMs);
}

app.post('/api/export', upload.array('frames', 450), async (req, res) => {
  const id = crypto.randomUUID();
  const dir = path.join(EXPORT_ROOT, id);
  const cleanupInputs = async () => {
    try {
      const files = await fsp.readdir(dir);
      await Promise.all(files.filter(f => f.startsWith('frame_') || f.startsWith('best.') || f.startsWith('best_') || f.startsWith('passlog') || f.startsWith('stage1_') || f.startsWith('opt_')).map(f => fsp.unlink(path.join(dir, f)).catch(() => {})));
    } catch {}
  };
  try {
    const meta = JSON.parse(req.body.meta || '{}');
    const files = (req.files || []).slice().sort((a, b) => {
      const na = parseInt(String(a.originalname).replace(/\D/g, ''), 10) || 0;
      const nb = parseInt(String(b.originalname).replace(/\D/g, ''), 10) || 0;
      return na - nb;
    });
    if (!files.length) return res.status(400).json({ error: 'هیچ فریمی برای خروجی ارسال نشده است.' });
    await fsp.mkdir(dir, { recursive: true });
    for (let i = 0; i < files.length; i++) {
      await fsp.writeFile(path.join(dir, `frame_${String(i).padStart(5, '0')}.png`), files[i].buffer);
    }

    const format = ['gif', 'mp4', 'webm', 'webp'].includes(meta.format) ? meta.format : 'gif';
    const requestedFps = Math.min(50, Math.max(1, Number(meta.fps) || 15));
    const baseWidth = Math.min(1920, Math.max(32, Math.round(Number(meta.width) || 480)));
    const ratio = Number(meta.ratio) || 1;
    const targetBytes = Math.min(500 * 1024 * 1024, Math.max(0, Number(meta.targetSizeMB || 0) * 1024 * 1024));
    const smartCompress = meta.smartCompress !== false && targetBytes > 0;
    const quality = meta.quality || 'balanced';
    const loop = meta.loop !== false;

    let attemptsUsed = 0;
    const startTime = Date.now();
    const outPath = path.join(dir, `giflab.${format}`);
    const bestPath = path.join(dir, `best.${format}`);
    const passlog = path.join(dir, 'passlog').replace(/\\/g, '/');
    const framesPattern = path.join(dir, 'frame_%05d.png');

    const sendStats = (s) => {
      res.json({
        url: `/api/output/${id}/${path.basename(outPath)}`,
        filename: path.basename(outPath),
        format,
        frames: files.length,
        targetBytes: targetBytes || null,
        targetRatio: targetBytes ? s.size / targetBytes : null,
        compressed: Boolean(s.compressed),
        underTarget: !targetBytes || s.size <= targetBytes,
        attempts: attemptsUsed,
        elapsedMs: Date.now() - startTime,
        ...s
      });
    };

    if (format === 'gif') {
      const ditherBase = ['sierra2_4a', 'bayer', 'none', 'floyd_steinberg'].includes(meta.dither) ? meta.dither : 'sierra2_4a';
      const maxColors = Math.min(256, Math.max(16, Number(meta.colors) || (quality === 'compact' ? 128 : 256)));
      const ultraGif = Boolean(meta.ultraGif);
      const hasGifsicle = typeof GIFSICLE_BIN === 'string' && fs.existsSync(GIFSICLE_BIN);
      const stageRawPath = path.join(dir, 'stage1_raw.gif');
      const stageOptPath = path.join(dir, 'opt_candidate.gif');

      const encodeGifLevel = async (level) => {
        let w = baseWidth, fps = requestedFps, colors = maxColors, dither = ditherBase, lossy = 0;
        if (ultraGif) {
          // Prioritize perceptual delta/lossy LZW compression before shrinking resolution or FPS.
          const rem = Math.max(0.001, 1 - level);
          const scale = Math.max(0.32, 1 - 0.68 * Math.pow(level, 2.1));
          w = Math.max(48, Math.round(baseWidth * scale));
          fps = Math.max(6, Math.round(requestedFps * Math.max(0.45, Math.pow(rem, 0.28))));
          colors = Math.max(64, Math.round(maxColors * Math.max(0.25, Math.pow(rem, 0.3))));
          lossy = Math.round(18 + 132 * Math.pow(level, 0.85));
          dither = 'bayer';
        } else if (level > 0) {
          const rem = Math.max(0.0005, 1 - level);
          const scale = Math.max(0.14, Math.pow(rem, 0.72));
          w = Math.max(48, Math.round(baseWidth * scale));
          fps = Math.max(4, Math.round(requestedFps * Math.max(0.2, Math.pow(rem, 0.55))));
          colors = Math.max(16, Math.round(maxColors * Math.max(0.05, Math.pow(rem, 0.4))));
          if (level >= 0.18) dither = 'bayer';
        }
        const h = Math.max(2, Math.round(w * ratio));
        const palette = `fps=${fps},scale=${w}:${h}:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=${colors}:stats_mode=diff[p];[s1][p]paletteuse=dither=${dither}:diff_mode=rectangle`;
        const rawTarget = ultraGif && hasGifsicle ? stageRawPath : outPath;
        await runFfmpeg([
          '-y', '-hide_banner', '-loglevel', 'error',
          '-framerate', String(requestedFps), '-i', framesPattern,
          '-filter_complex', palette, '-loop', loop ? '0' : '-1', '-f', 'gif', rawTarget
        ]);
        const rawSize = (await fsp.stat(rawTarget)).size;
        if (ultraGif && hasGifsicle) {
          const gifsicleArgs = ['-O3', '--lossy=' + lossy];
          if (colors < 256) gifsicleArgs.push('--colors', String(colors));
          gifsicleArgs.push('-o', stageOptPath, rawTarget);
          await runProcess(GIFSICLE_BIN, gifsicleArgs, 150000);
          const optSize = (await fsp.stat(stageOptPath)).size;
          if (optSize > rawSize) await fsp.copyFile(rawTarget, outPath);
          else await fsp.rename(stageOptPath, outPath).catch(async () => { await fsp.copyFile(stageOptPath, outPath); });
        }
        return { size: (await fsp.stat(outPath)).size, rawSize, width: w, height: h, fps, lossy: ultraGif ? lossy : 0 };
      };

      const first = await encodeGifLevel(0);
      attemptsUsed++;
      let chosen = first;
      if (smartCompress && first.size > targetBytes) {
        let lo = 0, hi = 1, bestUnder = null;
        for (let iter = 0; iter < 8; iter++) {
          const mid = (lo + hi) / 2;
          const st = await encodeGifLevel(mid);
          attemptsUsed++;
          if (st.size <= targetBytes) {
            if (!bestUnder || st.size > bestUnder.size) {
              bestUnder = st;
              await fsp.copyFile(outPath, bestPath);
            }
            if (st.size >= targetBytes * 0.94) break;
            hi = mid;
          } else {
            lo = mid;
          }
        }
        if (bestUnder) {
          await fsp.copyFile(bestPath, outPath);
          chosen = bestUnder;
        } else {
          chosen = await encodeGifLevel(1);
          attemptsUsed++;
        }
      }
      const originalSize = first.rawSize || first.size;
      return sendStats({ ...chosen, originalSize, compressed: chosen.size < originalSize || ultraGif });
    }

    if (format === 'mp4' || format === 'webm') {
      const isMp4 = format === 'mp4';
      let outWidth = evenDim(baseWidth);
      let outHeight = evenDim(outWidth * ratio);
      let outFps = requestedFps;

      if (!isMp4) {
        const crf = quality === 'high' ? 28 : quality === 'compact' ? 38 : 33;
        await runFfmpeg([
          '-y', '-hide_banner', '-loglevel', 'error', '-framerate', String(requestedFps), '-i', framesPattern,
          '-vf', `fps=${outFps},scale=${outWidth}:${outHeight}:flags=lanczos,format=yuv420p`,
          '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', String(crf), '-row-mt', '1', '-an', outPath
        ]);
      } else {
        const crf = quality === 'high' ? 20 : quality === 'compact' ? 27 : 23;
        await runFfmpeg([
          '-y', '-hide_banner', '-loglevel', 'error', '-framerate', String(requestedFps), '-i', framesPattern,
          '-vf', `fps=${outFps},scale=${outWidth}:${outHeight}:flags=lanczos,format=yuv420p`,
          '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf),
          '-profile:v', 'main', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', outPath
        ]);
      }
      const initialSize = (await fsp.stat(outPath)).size;
      attemptsUsed++;
      if (!smartCompress || initialSize <= targetBytes) {
        return sendStats({ size: initialSize, width: outWidth, height: outHeight, fps: outFps, compressed: false });
      }

      // Two-pass bitrate targeting adjusts dimensions/FPS only when target bitrate is physically too low.
      for (let k = 0; k < 4; k++) {
        const dur = files.length / requestedFps;
        const neededBps = (targetBytes * 8 / dur) * 0.95;
        const minSaneBps = outWidth * outHeight * outFps * 0.045;
        if (neededBps < minSaneBps && outWidth > 160) {
          outWidth = evenDim(outWidth * 0.86);
          outHeight = evenDim(outWidth * ratio);
          outFps = Math.max(10, Math.round(outFps * 0.92));
        } else break;
      }

      const duration = files.length / requestedFps;
      let bps = Math.max(20000, Math.floor(targetBytes * 8 / duration * 0.96));
      let bestUnder = null;
      let bestAny = null;
      const bestUnderPath = path.join(dir, `best_under.${format}`);
      const bestAnyPath = path.join(dir, `best_any.${format}`);

      const encodeTwoPass = async (bitrate) => {
        const common = ['-y', '-hide_banner', '-loglevel', 'error', '-framerate', String(requestedFps), '-i', framesPattern, '-vf', `fps=${outFps},scale=${outWidth}:${outHeight}:flags=lanczos,format=yuv420p`];
        if (isMp4) {
          await runFfmpeg([...common, '-c:v', 'libx264', '-preset', 'fast', '-b:v', String(Math.round(bitrate)), '-pass', '1', '-passlogfile', passlog, '-an', '-f', 'null', os.devNull], 300000);
          await runFfmpeg([...common, '-c:v', 'libx264', '-preset', 'medium', '-b:v', String(Math.round(bitrate)), '-pass', '2', '-passlogfile', passlog, '-profile:v', 'main', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', outPath], 300000);
        } else {
          await runFfmpeg([...common, '-c:v', 'libvpx-vp9', '-b:v', String(Math.round(bitrate)), '-pass', '1', '-passlogfile', passlog, '-row-mt', '1', '-cpu-used', '4', '-an', '-f', 'null', os.devNull], 300000);
          await runFfmpeg([...common, '-c:v', 'libvpx-vp9', '-b:v', String(Math.round(bitrate)), '-pass', '2', '-passlogfile', passlog, '-row-mt', '1', '-cpu-used', '3', '-an', outPath], 300000);
        }
        return (await fsp.stat(outPath)).size;
      };

      for (let iter = 0; iter < 4; iter++) {
        const size = await encodeTwoPass(bps);
        attemptsUsed++;
        const st = { size, width: outWidth, height: outHeight, fps: outFps };
        if (!bestAny || Math.abs(size - targetBytes) < Math.abs(bestAny.size - targetBytes)) {
          bestAny = st;
          await fsp.copyFile(outPath, bestAnyPath);
        }
        if (size <= targetBytes) {
          if (!bestUnder || size > bestUnder.size) {
            bestUnder = st;
            await fsp.copyFile(outPath, bestUnderPath);
          }
          if (size >= targetBytes * 0.93) break;
        }
        bps = Math.max(15000, Math.round(bps * (targetBytes * 0.965) / Math.max(1, size)));
      }

      const chosen = bestUnder || bestAny;
      await fsp.copyFile(bestUnder ? bestUnderPath : bestAnyPath, outPath);
      return sendStats({ ...chosen, compressed: chosen.size < initialSize });
    }

    // Animated WebP
    const webpWidth = evenDim(baseWidth);
    const webpHeight = evenDim(webpWidth * ratio);
    await runFfmpeg([
      '-y', '-hide_banner', '-loglevel', 'error',
      '-framerate', String(requestedFps), '-i', framesPattern,
      '-vf', `fps=${requestedFps},scale=${webpWidth}:${webpHeight}:flags=lanczos`,
      '-c:v', 'libwebp_anim', '-lossless', '0', '-quality', quality === 'high' ? '88' : '76',
      '-compression_level', '5', '-loop', '0', outPath
    ]);
    const size = (await fsp.stat(outPath)).size;
    attemptsUsed++;
    return sendStats({ size, width: webpWidth, height: webpHeight, fps: requestedFps, compressed: false });
  } catch (err) {
    res.status(500).json({ error: 'ساخت فایل خروجی با خطا مواجه شد: ' + String(err.message || '').slice(0, 300) });
  } finally {
    await cleanupInputs();
  }
});

app.get('/api/output/:jobId/:file', (req, res) => {
  const { jobId, file } = req.params;
  if (!/^[a-f0-9-]{36}$/i.test(jobId) || !/^giflab\.(gif|mp4|webm|webp)$/.test(file)) {
    return res.status(400).end('Invalid output path');
  }
  const filePath = path.resolve(EXPORT_ROOT, jobId, file);
  if (!filePath.startsWith(path.resolve(EXPORT_ROOT))) return res.status(403).end();
  res.setHeader('Content-Disposition', `attachment; filename="${file}"`);
  res.sendFile(filePath, err => {
    if (err && !res.headersSent) res.status(404).end();
  });
});

app.post('/api/reveal/:jobId/:file', (req, res) => {
  const { jobId, file } = req.params;
  if (!/^[a-f0-9-]{36}$/i.test(jobId) || !/^giflab\.(gif|mp4|webm|webp)$/.test(file)) {
    return res.status(400).json({ error: 'Invalid file' });
  }
  const filePath = path.resolve(EXPORT_ROOT, jobId, file);
  if (!filePath.startsWith(path.resolve(EXPORT_ROOT))) return res.status(403).end();
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File expired' });
  try {
    let child;
    if (process.platform === 'win32') {
      child = spawn('explorer.exe', ['/select,' + filePath], { stdio: 'ignore', windowsHide: false });
    } else if (process.platform === 'darwin') {
      child = spawn('open', ['-R', filePath], { stdio: 'ignore' });
    } else {
      child = spawn('xdg-open', [path.dirname(filePath)], { stdio: 'ignore' });
    }
    child.on('error', () => {});
    child.unref();
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Could not open file manager' });
  }
});

app.get('/api/health', (_req, res) => res.json({ ok: true }));

// Remove temporary media and exports older than 3 hours.
setInterval(async () => {
  const cutoff = Date.now() - 3 * 60 * 60 * 1000;
  for (const root of [UPLOAD_ROOT, EXPORT_ROOT]) {
    try {
      for (const name of await fsp.readdir(root)) {
        const p = path.join(root, name);
        const st = await fsp.stat(p).catch(() => null);
        if (st && st.mtimeMs < cutoff) await fsp.rm(p, { recursive: true, force: true }).catch(() => {});
      }
    } catch {}
  }
}, 30 * 60 * 1000).unref();

const HOST = process.env.HOST || '0.0.0.0';
app.listen(PORT, HOST, () => {
  console.log(`GifLab Persian is running at http://localhost:${PORT}`);
});
