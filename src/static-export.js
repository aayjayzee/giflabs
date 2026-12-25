import { GIFEncoder, quantize, applyPalette } from 'gifenc';
import { makeCanvas, canvasToBlob } from './gif.js';

const sleep0 = () => new Promise(r => setTimeout(r, 0));

function detectAlpha(data) {
  for (let i = 3; i < data.length; i += 64) if (data[i] < 128) return true;
  return false;
}

export async function exportMediaInBrowser(opts) {
  const {
    format, width, height, fps, colors, loop, targetSizeMB, quality,
    frames, renderScene, signal, onProgress
  } = opts;
  const targetBytes = Math.max(0, Number(targetSizeMB || 0) * 1024 * 1024);
  const requestedFps = Math.max(1, Math.min(50, Number(fps) || 15));

  if (format === 'gif') {
    const maxColors = Math.min(256, Math.max(16, Number(colors) || (quality === 'compact' ? 128 : 256)));
    const scratch = makeCanvas(width, height);
    const ctx = scratch.getContext('2d', { willReadFrequently: true });
    let attempts = 0;

    const encodeLevel = async (level, label) => {
      let w = width, f = requestedFps, c = maxColors;
      if (level > 0) {
        const rem = Math.max(0.0005, 1 - level);
        w = Math.max(64, Math.round(width * Math.max(0.2, Math.pow(rem, 0.65))));
        f = Math.max(5, Math.round(requestedFps * Math.max(0.3, Math.pow(rem, 0.55))));
        c = Math.max(32, Math.round(maxColors * Math.max(0.25, Math.pow(rem, 0.42))));
      }
      const h = Math.max(2, Math.round(w * (height / width)));
      scratch.width = w; scratch.height = h;

      const total = frames.length;
      const outCount = f >= requestedFps ? total : Math.max(1, Math.min(450, Math.round(total * f / requestedFps)));
      const gif = GIFEncoder();
      let hasAlphaMode = false;

      for (let k = 0; k < outCount; k++) {
        if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
        const srcIdx = Math.min(total - 1, Math.floor(k * total / outCount));
        renderScene(ctx, srcIdx, w, h);
        const rgba = ctx.getImageData(0, 0, w, h).data;
        if (k === 0) hasAlphaMode = detectAlpha(rgba);
        const fmt = hasAlphaMode ? 'rgba4444' : 'rgb565';
        const palette = quantize(rgba, c, { format: fmt, oneBitAlpha: true });
        const index = applyPalette(rgba, palette, fmt);
        const optsFrame = { palette, delay: Math.round(1000 / f), repeat: loop ? 0 : -1 };
        if (hasAlphaMode) {
          const ti = palette.findIndex(p => (p[3] ?? 255) < 128);
          if (ti >= 0) { optsFrame.transparent = true; optsFrame.transparentIndex = ti; }
        }
        gif.writeFrame(index, w, h, optsFrame);
        if (k % 4 === 0) {
          onProgress?.({
            percent: 8 + ((k + 1) / outCount) * 72,
            text: `${label} — فریم ${k + 1} از ${outCount}`
          });
          await sleep0();
        }
      }
      gif.finish();
      attempts++;
      const blob = new Blob([gif.bytes()], { type: 'image/gif' });
      return { blob, width: w, height: h, fps: f, colors: c };
    };

    const first = await encodeLevel(0, 'رمزگذاری GIF در مرورگر');
    let chosen = first;
    if (targetBytes && first.blob.size > targetBytes) {
      let lo = 0, hi = 1, bestUnder = null;
      for (let iter = 0; iter < 6; iter++) {
        const mid = (lo + hi) / 2;
        onProgress?.({ percent: 15 + iter * 12, text: `جستجوی نزدیک‌ترین کیفیت برای حجم هدف (${iter + 1}/۶)...` });
        const st = await encodeLevel(mid, `مرحله بهینه‌سازی ${iter + 1}`);
        if (st.blob.size <= targetBytes) {
          if (!bestUnder || st.blob.size > bestUnder.blob.size) bestUnder = st;
          if (st.blob.size >= targetBytes * 0.92) break;
          hi = mid;
        } else lo = mid;
      }
      chosen = bestUnder || (await encodeLevel(1, 'فشرده‌سازی حداکثری برای سقف حجم'));
    }
    const size = chosen.blob.size;
    return {
      blob: chosen.blob,
      format: 'gif',
      info: {
        format: 'gif', size, originalSize: first.blob.size,
        width: chosen.width, height: chosen.height, fps: chosen.fps,
        frames: frames.length, attempts, compressed: size < first.blob.size,
        targetRatio: targetBytes ? size / targetBytes : null,
        underTarget: !targetBytes || size <= targetBytes
      }
    };
  }

  if (format === 'mp4' || format === 'webm') {
    if (typeof MediaRecorder === 'undefined') throw new Error('مرورگر شما از رمزگذاری ویدئو با MediaRecorder پشتیبانی نمی‌کند؛ خروجی GIF را امتحان کنید.');
    const candidates = format === 'mp4'
      ? ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']
      : ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'];
    const mimeType = candidates.find(m => MediaRecorder.isTypeSupported(m));
    if (!mimeType) throw new Error('مرورگر فرمت ویدئویی مناسب برای رکورد خروجی پیدا نکرد.');
    const actualFormat = mimeType.includes('mp4') ? 'mp4' : 'webm';
    const outFps = Math.min(30, requestedFps);
    const durationSec = Math.max(0.4, frames.length / requestedFps);

    const recordPass = async (bitrate, passLabel) => {
      const cv = makeCanvas(width, height);
      const cctx = cv.getContext('2d');
      const stream = cv.captureStream(outFps);
      const chunks = [];
      let recorder;
      try {
        recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: Math.max(60000, Math.round(bitrate)) });
      } catch {
        recorder = new MediaRecorder(stream, { mimeType });
      }
      const done = new Promise((resolve, reject) => {
        recorder.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
        recorder.onerror = e => reject(e.error || new Error('MediaRecorder failed'));
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      });
      renderScene(cctx, 0, width, height);
      recorder.start(200);
      const startAt = performance.now();
      let lastIdx = -1;
      await new Promise(resolve => {
        const step = () => {
          if (signal.aborted) { resolve(); return; }
          const elapsed = (performance.now() - startAt) / 1000;
          const ratio = Math.min(1, elapsed / durationSec);
          const idx = Math.min(frames.length - 1, Math.floor(ratio * frames.length));
          if (idx !== lastIdx) { renderScene(cctx, idx, width, height); lastIdx = idx; }
          onProgress?.({ percent: 5 + ratio * 88, text: `${passLabel} (${ratio.toFixed(2)}) — ${Math.min(100, Math.round(ratio * 100))}%` });
          if (ratio >= 1) resolve(); else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
      if (recorder.state !== 'inactive') recorder.stop();
      const blob = await done;
      stream.getTracks().forEach(t => t.stop());
      if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      return blob;
    };

    let bitrate = targetBytes ? targetBytes * 8 / durationSec * 0.94 : 5_000_000;
    let blob = await recordPass(bitrate, actualFormat === 'mp4' ? 'ساخت ویدئوی MP4' : 'ساخت ویدئوی WebM');
    const firstSize = blob.size;
    let passes = 1;
    if (targetBytes && blob.size > targetBytes * 1.04) {
      bitrate = Math.max(70000, bitrate * (targetBytes * 0.93 / blob.size));
      blob = await recordPass(bitrate, 'تنظیم دقیق حجم ویدئو');
      passes++;
    }
    const size = blob.size;
    return {
      blob,
      format: actualFormat,
      info: {
        format: actualFormat, size, originalSize: firstSize,
        width, height, fps: outFps, frames: frames.length,
        attempts: passes, compressed: passes > 1 || size < firstSize,
        targetRatio: targetBytes ? size / targetBytes : null,
        underTarget: !targetBytes || size <= targetBytes,
        fallbackNote: actualFormat !== format ? `مرورگر شما کدک ${format.toUpperCase()} را در حالت مرورگر نداشت؛ خروجی ${actualFormat.toUpperCase()} ساخته شد.` : ''
      }
    };
  }

  // Static browser WebP fallback: current rendered frame as a high quality WebP still.
  const cv = makeCanvas(width, height);
  renderScene(cv.getContext('2d'), 0, width, height);
  const blob = await canvasToBlob(cv, 'image/webp', 0.88);
  return {
    blob, format: 'webp',
    info: {
      format: 'webp', size: blob.size, width, height, fps: 1, frames: 1,
      attempts: 1, compressed: false, underTarget: true, staticWebp: true
    }
  };
}
