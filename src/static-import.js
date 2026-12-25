function decodeEntities(s) {
  return String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

function unescapeRedditUrl(s) {
  return decodeEntities(String(s || '')).replace(/\\\//g, '/');
}

function fileNameFromUrl(url, fallback = 'media') {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || '');
    return last.slice(0, 90) || fallback;
  } catch { return fallback; }
}

async function fetchAsMediaBlob(targetUrl, signal) {
  const res = await fetch(targetUrl, { mode: 'cors', signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  if (!blob.size) throw new Error('فایل خالی است.');
  const head = new TextDecoder().decode(new Uint8Array(await blob.slice(0, 64).arrayBuffer()));
  const type = (blob.type || res.headers.get('content-type') || '').toLowerCase();
  if (type.includes('text/html') || head.trim().startsWith('<')) {
    return { blob, isHtml: true };
  }
  const isGif = head.startsWith('GIF87a') || head.startsWith('GIF89a');
  const isVideo = type.startsWith('video/') || /\.(mp4|webm|mov)(\?|$)/i.test(targetUrl) || head.slice(4, 8) === 'ftyp';
  return { blob, isGif, isVideo, name: fileNameFromUrl(targetUrl, isGif ? 'image.gif' : 'video.mp4'), url: targetUrl };
}

function collectRedditCandidates(post) {
  const urls = [];
  const push = u => { if (u) urls.push(unescapeRedditUrl(u)); };
  const rv = post.secure_media?.reddit_video || post.media?.reddit_video;
  if (rv?.fallback_url) push(rv.fallback_url);
  const variants = post.preview?.images?.[0]?.variants;
  if (variants?.mp4?.source?.url) push(variants.mp4.source.url);
  if (variants?.gif?.source?.url) push(variants.gif.source.url);
  if (post.url_overridden_by_dest) push(post.url_overridden_by_dest);
  if (post.url) push(post.url);
  if (post.media_metadata) {
    for (const m of Object.values(post.media_metadata)) push(m?.s?.u || m?.s?.gif);
  }
  return [...new Set(urls)].filter(u => /^https?:\/\//i.test(u));
}

export async function importLinkDirectInBrowser(inputUrl, { signal, onProgress } = {}) {
  let u;
  try { u = new URL(inputUrl); } catch { throw new Error('لینک واردشده معتبر نیست.'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('لینک باید با http یا https شروع شود.');

  const looksRedditPost = /(^|\.)reddit\.com$/i.test(u.hostname) && /\/comments\//i.test(u.pathname);
  const candidates = [];
  if (looksRedditPost) {
    onProgress?.('در حال خواندن اطلاعات عمومی پست ردیت از مرورگر...');
    const clean = u.pathname.replace(/\/$/, '');
    const jsonUrl = `https://www.reddit.com${clean}.json?raw_json=1`;
    try {
      const r = await fetch(jsonUrl, { mode: 'cors', signal, headers: { Accept: 'application/json' } });
      if (r.ok) {
        const data = await r.json();
        const post = data?.[1]?.data?.children?.[0]?.data;
        if (post) candidates.push(...collectRedditCandidates(post));
      }
    } catch {}
  } else {
    candidates.push(inputUrl);
  }

  if (!candidates.length) {
    throw new Error('مرورگر اجازه خواندن اطلاعات این لینک را به دلیل محدودیت CORS نداد. لینک مستقیم فایل GIF/MP4 را وارد کنید، فایل را آپلود کنید یا در بخش سرور کمکی آدرس http://localhost:4173 را متصل کنید.');
  }

  let lastErr = null;
  for (const candidate of candidates.slice(0, 4)) {
    onProgress?.('در حال دریافت فایل رسانه در مرورگر...');
    try {
      let found = await fetchAsMediaBlob(candidate, signal);
      if (found.isHtml) {
        // Try to locate a direct media URL inside public meta tags if CORS allowed the page.
        const html = (await found.blob.text()).slice(0, 400000);
        const m = html.match(/property=["']og:video(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i)
          || html.match(/content=["']([^"']+)["'][^>]+property=["']og:video["']/i)
          || html.match(/property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
        if (!m) throw new Error('صفحه HTML بود، نه فایل رسانه.');
        found = await fetchAsMediaBlob(new URL(decodeEntities(m[1]), candidate).toString(), signal);
        if (found.isHtml) throw new Error('رسانه مستقیم پیدا نشد.');
      }
      if (!found.isGif && !found.isVideo) {
        // Fall through to editor decoder verification if binary looks like media.
        if (found.blob.size < 1024) throw new Error('محتوای فایل بسیار کوتاه است.');
      }
      const blob = found.isGif
        ? new Blob([found.blob], { type: 'image/gif' })
        : new Blob([found.blob], { type: found.blob.type || 'video/mp4' });
      return {
        localBlob: blob,
        isGif: found.isGif,
        name: found.name || fileNameFromUrl(candidate),
        sourceUrl: inputUrl
      };
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      lastErr = err;
    }
  }

  throw new Error('دریافت مستقیم این لینک از داخل مرورگر (روی دامنه github.io) با محدودیت CORS شبکه اجتماعی مواجه شد. برای دانلود کامل لینک‌های X و پیج‌های اجتماعی، در بخش «اتصال سرور کمکی» آدرس http://localhost:4173 (پس از اجرای npm start) را وارد کنید، یا فایل را دانلود و آپلود کنید. ' + (lastErr?.message ? `(${lastErr.message})` : ''));
}
