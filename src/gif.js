import { parseGIF, decompressFrames } from 'gifuct-js';

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function cloneCanvas(src) {
  const c = makeCanvas(src.width, src.height);
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}

export function decodeGifBuffer(arrayBuffer, maxFrames = 300) {
  const head = new TextDecoder().decode(new Uint8Array(arrayBuffer, 0, Math.min(6, arrayBuffer.byteLength)));
  if (head !== 'GIF87a' && head !== 'GIF89a') {
    throw new Error('فایل دریافتی یک تصویر GIF معتبر نیست. لینک مستقیم فایل GIF را وارد کنید یا فایل را ذخیره و آپلود کنید.');
  }
  const gif = parseGIF(arrayBuffer);
  const decoded = decompressFrames(gif, true);
  if (!decoded.length) throw new Error('هیچ فریمی در فایل GIF پیدا نشد.');
  const width = gif.lsd.width;
  const height = gif.lsd.height;
  const total = decoded.length;
  const step = total > maxFrames ? total / maxFrames : 1;

  const work = makeCanvas(width, height);
  const wctx = work.getContext('2d', { willReadFrequently: true });
  const patchCanvas = makeCanvas(width, height);
  const pctx = patchCanvas.getContext('2d');
  let snapshotBeforePrev = null;
  let prev = null;
  const frames = [];
  const indices = [];
  for (let i = 0; i < total; i += step) indices.push(Math.floor(i));

  for (const targetIndex of indices) {
    for (let j = prev ? (prev.sourceIndex + 1) : 0; j <= targetIndex; j++) {
      const frame = decoded[j];
      if (!frame) continue;
      if (prev) {
        if (prev.disposalType === 2) {
          wctx.clearRect(prev.dims.left, prev.dims.top, prev.dims.width, prev.dims.height);
        } else if (prev.disposalType === 3 && snapshotBeforePrev) {
          wctx.clearRect(0, 0, width, height);
          wctx.drawImage(snapshotBeforePrev, 0, 0);
        }
      }
      snapshotBeforePrev = cloneCanvas(work);
      patchCanvas.width = frame.dims.width;
      patchCanvas.height = frame.dims.height;
      pctx.putImageData(new ImageData(new Uint8ClampedArray(frame.patch), frame.dims.width, frame.dims.height), 0, 0);
      wctx.drawImage(patchCanvas, frame.dims.left, frame.dims.top);
      prev = { ...frame, sourceIndex: j };
    }
    const delay = Math.max(20, Number(prev.delay) || 80);
    frames.push({ canvas: cloneCanvas(work), delay });
  }

  const avgDelay = frames.reduce((s, f) => s + f.delay, 0) / Math.max(1, frames.length);
  const fps = Math.min(50, Math.max(1, Math.round(1000 / avgDelay)));
  return { frames, width, height, fps, sampled: total > maxFrames };
}

export async function extractVideoFrames(video, opts, onProgress, signal) {
  const { start, duration, fps, width } = opts;
  const targetW = width === 0 ? video.videoWidth : Math.min(width, video.videoWidth || width);
  const targetH = Math.max(2, Math.round((video.videoHeight / video.videoWidth) * targetW));
  const end = Math.min(video.duration || (start + duration), start + duration);
  const step = 1 / fps;
  const total = Math.max(1, Math.floor((end - start) / step));
  const frames = [];
  video.muted = true;
  video.playsInline = true;

  for (let i = 0; i < total; i++) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const t = Math.min(Math.max(0, start + i * step), Math.max(0, (video.duration || end) - 0.02));
    await seekVideo(video, t);
    const canvas = makeCanvas(targetW, targetH);
    canvas.getContext('2d').drawImage(video, 0, 0, targetW, targetH);
    frames.push({ canvas, delay: Math.round(1000 / fps) });
    onProgress?.((i + 1) / total, i + 1, total);
    if (i % 3 === 0) await new Promise(r => setTimeout(r, 0));
  }
  return { frames, width: targetW, height: targetH, fps, sampled: false };
}

function seekVideo(video, time) {
  return new Promise((resolve, reject) => {
    if (Math.abs(video.currentTime - time) < 0.001 && video.readyState >= 2) {
      resolve();
      return;
    }
    const timer = setTimeout(() => { cleanup(); resolve(); }, 4000);
    const onSeeked = () => {
      cleanup();
      requestAnimationFrame(() => resolve());
    };
    const onError = () => { cleanup(); reject(new Error('خواندن فریم ویدئو ممکن نشد.')); };
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
    };
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onError);
    video.currentTime = time;
  });
}

export function canvasToBlob(canvas, type = 'image/png', quality = 0.95) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(b => b ? resolve(b) : reject(new Error('تبدیل تصویر با خطا مواجه شد.')), type, quality);
  });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
