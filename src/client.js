import JSZip from 'jszip';
import { decodeGifBuffer, extractVideoFrames, makeCanvas, canvasToBlob, downloadBlob, formatBytes } from './gif.js';
import { listCreations, putCreation, removeCreation, clearCreations, HISTORY_LIMIT } from './history.js';
import { exportMediaInBrowser } from './static-export.js';
import { importLinkDirectInBrowser } from './static-import.js';

const $ = id => document.getElementById(id);

const FONT_GROUPS = [
  {
    label: 'فونت‌های فارسی',
    fonts: [
      { family: 'Vazirmatn', label: 'وزیرمتن — مدرن و خوانا' },
      { family: 'Lalezar', label: 'لاله‌زار — تیتر ضخیم' },
      { family: 'Markazi Text', label: 'مرکزی — کلاسیک کتابی' },
      { family: 'Amiri', label: 'امیری — نسخ کلاسیک' },
      { family: 'Mirza', label: 'میرزا — تیتر خوشنویسی' },
      { family: 'Noto Naskh Arabic', label: 'نوتو نسخ — رسمی' },
      { family: 'Reem Kufi', label: 'ریم کوفی — هندسی' },
      { family: 'Changa', label: 'چانگا — مدرن و گرد' },
      { family: 'Tajawal', label: 'تجول — ساده و تمیز' }
    ]
  },
  {
    label: 'English Fonts',
    fonts: [
      { family: 'Anton', label: 'Anton — Heavy Display' },
      { family: 'Bebas Neue', label: 'Bebas Neue — Tall Poster' },
      { family: 'Bangers', label: 'Bangers — Comic / Meme' },
      { family: 'Lobster', label: 'Lobster — Script' },
      { family: 'Playfair Display', label: 'Playfair — Editorial Serif' },
      { family: 'Space Mono', label: 'Space Mono — Typewriter' },
      { family: 'Oswald', label: 'Oswald — Modern Condensed' },
      { family: 'Montserrat', label: 'Montserrat — Geometric' }
    ]
  }
];

const DEFAULT_ADJUST = { preset: 'none', brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0, sepia: 0, grayscale: 0 };
const FILTER_PRESETS = {
  none: { ...DEFAULT_ADJUST },
  vivid: { brightness: 100, contrast: 112, saturate: 145, hue: 0, blur: 0, sepia: 0, grayscale: 0 },
  bw: { brightness: 100, contrast: 112, saturate: 100, hue: 0, blur: 0, sepia: 0, grayscale: 100 },
  vintage: { brightness: 105, contrast: 105, saturate: 85, hue: 0, blur: 0, sepia: 45, grayscale: 0 },
  cool: { brightness: 100, contrast: 104, saturate: 118, hue: -18, blur: 0, sepia: 0, grayscale: 0 },
  warm: { brightness: 105, contrast: 103, saturate: 122, hue: 0, blur: 0, sepia: 22, grayscale: 0 },
  noir: { brightness: 92, contrast: 145, saturate: 100, hue: 0, blur: 0, sepia: 0, grayscale: 100 },
  cyber: { brightness: 102, contrast: 125, saturate: 160, hue: 32, blur: 0, sepia: 0, grayscale: 0 }
};

const FORMAT_HINTS = {
  gif: 'GIF استاندارد (۲۵۶ رنگ، تکرار بی‌نهایت) در تلگرام، واتساپ و سایت‌ها پخش می‌شود.',
  mp4: 'ویدئوی H.264 بدون صدا — مناسب وضعیت واتساپ، استوری و جایی که GIF حجم زیادی دارد.',
  webm: 'فرمت ویدئویی باز VP9 مناسب سایت‌ها و مرورگرهای مدرن.',
  webp: 'انیمیشن WebP با کیفیت و حجم بسیار بهتر از GIF در وب؛ ممکن است بعضی پیام‌رسان‌ها آن را تصویر ثابت ببینند.'
};
const MIME_MAP = { gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm', webp: 'image/webp' };

const state = {
  loaded: false,
  sourceName: '',
  sourceUrl: '',
  frames: [],
  fullW: 0,
  fullH: 0,
  baseFps: 15,
  fps: 15,
  crop: { x: 0, y: 0, w: 1, h: 1 },
  texts: [],
  censors: [],
  adjust: { ...DEFAULT_ADJUST },
  selectedTextId: null,
  selectedCensorId: null,
  viewIndex: 0,
  playing: false,
  activeToolTab: 'text',
  exportFormat: 'gif',
  quality: 'balanced',
  checkedFrames: new Set(),
  brushOn: false,
  cropMode: false,
  cropDraft: null,
  cropAspect: null
};

let undoStack = [];
let redoStack = [];
let customFontLabels = {};
let customFontAssets = new Map();
let customObjectUrls = [];
let historyCache = [];
let historyUrls = [];
let historyRenderSeq = 0;
let historyPreviewItem = null;
let historyModalUrl = null;
let historyModalThumbUrl = null;
let pendingShareFallback = null;
let importAbort = null;
let pendingVideo = null;
let videoElement = null;
let exportAbort = null;
let exportBusy = false;
let lastExport = null;
let lastExportBlobUrl = null;
let activeStroke = null;
let pointerAction = null;
let cropRatioValue = null;
let thumbTimer = null;
let thumbRenderToken = 0;
let thumbCards = [];
let lastTickTime = performance.now();
let frameAccumulator = 0;
const canvasIds = new WeakMap();
let nextCanvasId = 1;

function uid() {
  return (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(36).slice(2));
}
function cloneJSON(v) { return JSON.parse(JSON.stringify(v)); }
function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }
function nextPaint() { return new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); }
function canvasKey(c) { if (!canvasIds.has(c)) canvasIds.set(c, nextCanvasId++); return canvasIds.get(c); }
function getSelectedText() { return state.texts.find(t => t.id === state.selectedTextId) || null; }
function getSelectedCensor() { return state.censors.find(c => c.id === state.selectedCensorId) || null; }

function toast(message, type = 'info', duration = 4400) {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const icon = type === 'error' ? 'i-alert' : type === 'success' ? 'i-check' : 'i-spark';
  el.innerHTML = `<svg><use href="#${icon}"/></svg><span></span>`;
  el.querySelector('span').textContent = message;
  $('toastContainer').appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; setTimeout(() => el.remove(), 260); }, duration);
}

function toPersianDigits(str) {
  return String(str).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
}

function takeSnapshot() {
  return {
    frames: state.frames.slice(),
    crop: { ...state.crop },
    fullW: state.fullW, fullH: state.fullH,
    texts: cloneJSON(state.texts),
    censors: cloneJSON(state.censors),
    adjust: { ...state.adjust },
    fps: state.fps,
    viewIndex: state.viewIndex
  };
}

function snapshotSig(s) {
  return JSON.stringify({
    f: s.frames.map(f => canvasKey(f.canvas) + ':' + f.strokes.length),
    crop: s.crop, texts: s.texts, censors: s.censors, adjust: s.adjust, fps: s.fps
  });
}

function pushHistory() {
  const snap = takeSnapshot();
  const last = undoStack[undoStack.length - 1];
  if (last && snapshotSig(last) === snapshotSig(snap)) return;
  undoStack.push(snap);
  if (undoStack.length > 35) undoStack.shift();
  redoStack = [];
  updateUndoButtons();
}

function restoreSnapshot(snap) {
  state.frames = snap.frames;
  state.crop = { ...snap.crop };
  state.fullW = snap.fullW; state.fullH = snap.fullH;
  state.texts = cloneJSON(snap.texts);
  state.censors = cloneJSON(snap.censors);
  state.adjust = { ...snap.adjust };
  state.fps = snap.fps;
  state.viewIndex = clamp(snap.viewIndex, 0, Math.max(0, state.frames.length - 1));
  state.cropMode = false;
  $('cropActionBar').hidden = true;
  if (!getSelectedText()) state.selectedTextId = state.texts[state.texts.length - 1]?.id || null;
  if (!getSelectedCensor()) state.selectedCensorId = null;
  $('fpsInput').value = state.fps;
  fitStageToViewport();
  syncAllControls();
  renderPreview();
  scheduleThumbs();
  updateUndoButtons();
}

function undo() {
  if (!undoStack.length || !state.loaded) return;
  redoStack.push(takeSnapshot());
  restoreSnapshot(undoStack.pop());
}

function redo() {
  if (!redoStack.length || !state.loaded) return;
  undoStack.push(takeSnapshot());
  restoreSnapshot(redoStack.pop());
}

function updateUndoButtons() {
  $('undoBtn').disabled = !undoStack.length || !state.loaded;
  $('redoBtn').disabled = !redoStack.length || !state.loaded;
}

async function preloadFonts() {
  const loads = [];
  for (const g of FONT_GROUPS) {
    for (const f of g.fonts) loads.push(document.fonts.load(`400 36px "${f.family}"`, 'سلام دنیا Sample 123'));
  }
  await Promise.allSettled(loads);
}

function populateFontSelect() {
  const sel = $('fontFamily');
  sel.innerHTML = '';
  for (const group of FONT_GROUPS) {
    const og = document.createElement('optgroup');
    og.label = group.label;
    for (const f of group.fonts) {
      const opt = document.createElement('option');
      opt.value = f.family;
      opt.textContent = f.label;
      opt.style.fontFamily = f.family;
      og.appendChild(opt);
    }
    sel.appendChild(og);
  }
}

// ---------- Rendering ----------
function buildFilterString(a, scale = 1) {
  const parts = [];
  if (a.brightness !== 100) parts.push(`brightness(${a.brightness}%)`);
  if (a.contrast !== 100) parts.push(`contrast(${a.contrast}%)`);
  if (a.saturate !== 100) parts.push(`saturate(${a.saturate}%)`);
  if (a.sepia) parts.push(`sepia(${a.sepia}%)`);
  if (a.grayscale) parts.push(`grayscale(${a.grayscale}%)`);
  if (a.hue) parts.push(`hue-rotate(${a.hue}deg)`);
  if (a.blur) parts.push(`blur(${(a.blur * scale).toFixed(2)}px)`);
  return parts.length ? parts.join(' ') : 'none';
}

function makeFontString(layer, fs) {
  const weight = layer.bold ? 800 : (layer.fontFamily === 'Mirza' ? 700 : 400);
  return `${layer.italic ? 'italic ' : ''}${weight} ${Math.max(1, fs)}px "${layer.fontFamily}", Tahoma, sans-serif`;
}

function wrapLines(ctx, text, maxWidth) {
  const out = [];
  const paragraphs = String(text || '').split('\n');
  for (const p of paragraphs) {
    if (!p) { out.push(''); continue; }
    if (ctx.measureText(p).width <= maxWidth) { out.push(p); continue; }
    const words = p.split(/(\s+)/).filter(s => s.length);
    let line = '';
    for (const w of words) {
      const candidate = line + w;
      if (line && ctx.measureText(candidate).width > maxWidth) {
        out.push(line.trim());
        line = w.trimStart();
      } else {
        line = candidate;
      }
      while (ctx.measureText(line).width > maxWidth && line.length > 1) {
        let cut = Math.max(1, Math.floor(line.length * 0.85));
        while (cut > 1 && ctx.measureText(line.slice(0, cut)).width > maxWidth) cut--;
        out.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    if (line) out.push(line);
  }
  return out.length ? out : [''];
}

function measureLayer(ctx, layer, W) {
  const scale = W / state.crop.w;
  const fs = Math.max(4, layer.fontSize * scale);
  ctx.save();
  ctx.font = makeFontString(layer, fs);
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${(layer.letterSpacing || 0) * scale}px`;
  const lines = wrapLines(ctx, layer.text, W * 0.9);
  const widths = lines.map(l => ctx.measureText(l).width || fs * 0.5);
  const blockW = Math.max(...widths, fs * 0.5);
  const lineH = fs * (layer.lineHeight || 1.2);
  const totalH = lines.length * lineH;
  ctx.restore();
  return { scale, fs, lines, lineH, totalH, bgW: blockW + fs * 0.72, bgH: totalH + fs * 0.36, boxW: Math.max(blockW, fs) + fs * 0.24, boxH: totalH + fs * 0.2 };
}

function drawTextLayer(ctx, layer, W, H) {
  const m = measureLayer(ctx, layer, W);
  ctx.save();
  ctx.globalAlpha = layer.opacity ?? 1;
  ctx.translate(W * layer.x / 100, H * layer.y / 100);
  ctx.rotate((layer.rotation || 0) * Math.PI / 180);
  ctx.font = makeFontString(layer, m.fs);
  ctx.direction = layer.direction === 'auto' ? (/[\u0600-\u06FF]/.test(layer.text) ? 'rtl' : 'ltr') : layer.direction;
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${(layer.letterSpacing || 0) * m.scale}px`;
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  if (layer.bg) {
    ctx.save();
    ctx.globalAlpha = (layer.opacity ?? 1) * (layer.bgOpacity ?? 0.7);
    ctx.fillStyle = layer.bgColor || '#000000';
    ctx.shadowColor = layer.shadow ? 'rgba(0,0,0,.45)' : 'transparent';
    ctx.shadowBlur = layer.shadow ? m.fs * 0.2 : 0;
    const r = layer.bgRounded !== false ? m.fs * 0.24 : 0;
    ctx.beginPath();
    ctx.roundRect(-m.bgW / 2, -m.bgH / 2, m.bgW, m.bgH, r);
    ctx.fill();
    ctx.restore();
  }

  for (let i = 0; i < m.lines.length; i++) {
    const line = m.lines[i];
    const cy = -m.totalH / 2 + m.lineH * (i + 0.5) + m.fs * 0.04;
    let tx = 0;
    if (layer.align === 'right') { tx = m.bgW / 2 - m.fs * 0.36; ctx.textAlign = 'right'; }
    else if (layer.align === 'left') { tx = -m.bgW / 2 + m.fs * 0.36; ctx.textAlign = 'left'; }
    else ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (layer.stroke && layer.strokeWidth > 0) {
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = layer.strokeColor || '#000000';
      ctx.lineWidth = layer.strokeWidth * m.scale;
      ctx.strokeText(line, tx, cy, W * 0.94);
    }
    ctx.fillStyle = layer.color || '#ffffff';
    if (layer.shadow && !layer.bg) {
      ctx.shadowColor = 'rgba(0,0,0,.62)';
      ctx.shadowBlur = m.fs * 0.2;
      ctx.shadowOffsetY = m.fs * 0.04;
    } else {
      ctx.shadowColor = 'transparent';
    }
    ctx.fillText(line, tx, cy, W * 0.94);
    ctx.shadowColor = 'transparent';
  }
  ctx.restore();
}

function drawStrokes(ctx, strokes, W, H) {
  const scale = W / state.crop.w;
  for (const s of strokes || []) {
    if (!s.points.length) continue;
    ctx.save();
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
    ctx.lineWidth = s.size * scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (s.points.length === 1) {
      ctx.beginPath();
      ctx.arc(s.points[0].x * W, s.points[0].y * H, s.size * scale / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(s.points[0].x * W, s.points[0].y * H);
      for (let i = 1; i < s.points.length - 1; i++) {
        const mx = (s.points[i].x + s.points[i + 1].x) / 2 * W;
        const my = (s.points[i].y + s.points[i + 1].y) / 2 * H;
        ctx.quadraticCurveTo(s.points[i].x * W, s.points[i].y * H, mx, my);
      }
      const last = s.points[s.points.length - 1];
      ctx.lineTo(last.x * W, last.y * H);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawCensors(ctx, idx, W, H) {
  const scale = W / state.crop.w;
  for (const c of state.censors) {
    if (idx < c.startFrame || idx > c.endFrame) continue;
    const x = c.x * (W / state.crop.w);
    const y = c.y * (H / state.crop.h);
    const w = c.w * (W / state.crop.w);
    const h = c.h * (H / state.crop.h);
    if (w < 1 || h < 1) continue;
    if (c.mode === 'black') {
      ctx.fillStyle = '#000000';
      ctx.fillRect(x, y, w, h);
    } else if (c.mode === 'pixelate') {
      const block = Math.max(2, c.strength * scale * 0.6);
      const sw = Math.max(1, Math.round(w / block));
      const sh = Math.max(1, Math.round(h / block));
      const tiny = makeCanvas(sw, sh);
      const tctx = tiny.getContext('2d');
      tctx.drawImage(ctx.canvas, x, y, w, h, 0, 0, sw, sh);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tiny, 0, 0, sw, sh, x, y, w, h);
      ctx.restore();
    } else {
      const radius = Math.max(4, c.strength * scale);
      const pad = radius * 2;
      const region = makeCanvas(w + pad * 2, h + pad * 2);
      const rctx = region.getContext('2d');
      rctx.drawImage(ctx.canvas, x - pad, y - pad, w + pad * 2, h + pad * 2, 0, 0, w + pad * 2, h + pad * 2);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      ctx.filter = `blur(${radius.toFixed(1)}px)`;
      ctx.drawImage(region, x - pad, y - pad, w + pad * 2, h + pad * 2);
      ctx.restore();
    }
  }
}

function renderScene(ctx, idx, W, H) {
  const frame = state.frames[idx];
  if (!frame) return;
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.filter = buildFilterString(state.adjust, W / state.crop.w);
  ctx.drawImage(frame.canvas, state.crop.x, state.crop.y, state.crop.w, state.crop.h, 0, 0, W, H);
  ctx.restore();

  drawCensors(ctx, idx, W, H);
  drawStrokes(ctx, frame.strokes, W, H);
  if (activeStroke && idx === state.viewIndex) drawStrokes(ctx, [activeStroke], W, H);
  for (const layer of state.texts) {
    if (layer.hidden) continue;
    if (idx < layer.startFrame || idx > layer.endFrame) continue;
    if (!String(layer.text || '').trim()) continue;
    drawTextLayer(ctx, layer, W, H);
  }
}

function drawRotatedRect(ctx, cx, cy, w, h, rad, u) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rad);
  ctx.strokeRect(-w / 2, -h / 2, w, h);
  ctx.fillStyle = '#a78bfa';
  ctx.fillRect(w / 2 - 6 * u, h / 2 - 6 * u, 12 * u, 12 * u);
  ctx.strokeStyle = '#05060a';
  ctx.lineWidth = u;
  ctx.strokeRect(w / 2 - 6 * u, h / 2 - 6 * u, 12 * u, 12 * u);
  ctx.restore();
}

function getTextHandlePos(layer, W, H) {
  const octx = $('overlay').getContext('2d');
  const m = measureLayer(octx, layer, W);
  const cx = W * layer.x / 100, cy = H * layer.y / 100;
  const rad = (layer.rotation || 0) * Math.PI / 180;
  const lx = m.boxW / 2, ly = m.boxH / 2;
  return {
    x: cx + lx * Math.cos(rad) - ly * Math.sin(rad),
    y: cy + lx * Math.sin(rad) + ly * Math.cos(rad),
    m, cx, cy, rad
  };
}

function drawOverlay() {
  const ov = $('overlay');
  const ctx = ov.getContext('2d');
  ctx.clearRect(0, 0, ov.width, ov.height);
  if (!state.loaded) return;
  const W = ov.width, H = ov.height;
  const u = W / (ov.clientWidth || W);

  if (state.cropMode && state.cropDraft) {
    const d = state.cropDraft;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.58)';
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.rect(d.x, d.y, d.w, d.h);
    ctx.fill('evenodd');
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2 * u;
    ctx.setLineDash([]);
    ctx.strokeRect(d.x, d.y, d.w, d.h);
    ctx.strokeStyle = 'rgba(255,255,255,.25)';
    ctx.lineWidth = u;
    for (let i = 1; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(d.x + d.w * i / 3, d.y); ctx.lineTo(d.x + d.w * i / 3, d.y + d.h);
      ctx.moveTo(d.x, d.y + d.h * i / 3); ctx.lineTo(d.x + d.w, d.y + d.h * i / 3);
      ctx.stroke();
    }
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(d.x + d.w - 7 * u, d.y + d.h - 7 * u, 14 * u, 14 * u);
    ctx.restore();
    return;
  }

  for (const c of state.censors) {
    const activeNow = state.viewIndex >= c.startFrame && state.viewIndex <= c.endFrame;
    if (!activeNow && c.id !== state.selectedCensorId) continue;
    const selected = c.id === state.selectedCensorId;
    const visibleTool = state.activeToolTab === 'image' || selected;
    if (!visibleTool) continue;
    ctx.save();
    ctx.strokeStyle = selected ? '#fbbf24' : 'rgba(251,191,36,.45)';
    ctx.lineWidth = (selected ? 2 : 1.2) * u;
    ctx.setLineDash(selected ? [] : [5 * u, 4 * u]);
    ctx.strokeRect(c.x, c.y, c.w, c.h);
    if (selected) {
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(c.x + c.w - 6 * u, c.y + c.h - 6 * u, 12 * u, 12 * u);
      ctx.font = `${11 * u}px Vazirmatn, sans-serif`;
      ctx.fillStyle = '#fde68a';
      ctx.fillText('سانسور — کشیدن / تغییر اندازه', c.x + 4 * u, Math.max(12 * u, c.y - 6 * u));
    }
    ctx.restore();
  }

  if (state.activeToolTab === 'text' && !state.brushOn) {
    const layer = getSelectedText();
    if (layer && layer.text.trim() && !layer.hidden) {
      const p = getTextHandlePos(layer, W, H);
      ctx.save();
      ctx.translate(p.cx, p.cy);
      ctx.rotate(p.rad);
      ctx.strokeStyle = '#a78bfa';
      ctx.lineWidth = 1.6 * u;
      ctx.setLineDash([5 * u, 4 * u]);
      ctx.strokeRect(-p.m.boxW / 2, -p.m.boxH / 2, p.m.boxW, p.m.boxH);
      ctx.fillStyle = '#c4b5fd';
      ctx.fillRect(p.m.boxW / 2 - 6 * u, p.m.boxH / 2 - 6 * u, 12 * u, 12 * u);
      ctx.restore();
    }
  }
}

function renderPreview() {
  if (!state.loaded || !state.frames.length) return;
  const idx = clamp(state.viewIndex, 0, state.frames.length - 1);
  renderScene($('stage').getContext('2d'), idx, $('stage').width, $('stage').height);
  drawOverlay();
  syncTransportUI();
}

function fitStageToViewport() {
  if (!state.loaded) return;
  const stage = $('stage'), ov = $('overlay');
  if (stage.width !== state.crop.w || stage.height !== state.crop.h) {
    stage.width = state.crop.w;
    stage.height = state.crop.h;
    ov.width = state.crop.w;
    ov.height = state.crop.h;
  }
  const box = $('canvasStage');
  const availW = Math.max(120, box.clientWidth - 44);
  const availH = Math.max(140, box.clientHeight - 44);
  const scale = Math.min(availW / state.crop.w, availH / state.crop.h, 1.4);
  const cssW = Math.max(40, Math.round(state.crop.w * scale));
  const cssH = Math.max(40, Math.round(state.crop.h * scale));
  stage.style.width = cssW + 'px';
  stage.style.height = cssH + 'px';
  ov.style.width = cssW + 'px';
  ov.style.height = cssH + 'px';
  $('canvasDims').textContent = `${state.crop.w} × ${state.crop.h}`;
}

function tick(now) {
  const dt = Math.min(120, now - lastTickTime);
  lastTickTime = now;
  if (state.loaded && state.playing && state.frames.length > 1) {
    frameAccumulator += dt;
    const step = 1000 / Math.max(1, state.fps);
    let changed = false;
    while (frameAccumulator >= step) {
      frameAccumulator -= step;
      state.viewIndex = (state.viewIndex + 1) % state.frames.length;
      changed = true;
    }
    if (changed) renderPreview();
  }
  requestAnimationFrame(tick);
}

// ---------- UI Sync ----------
function syncTransportUI() {
  const total = state.frames.length;
  const current = total ? state.viewIndex + 1 : 0;
  $('frameCounter').textContent = `${toPersianDigits(current)} / ${toPersianDigits(total)}`;
  $('framePanelIndex').textContent = `فریم ${toPersianDigits(current)}`;
  $('positionSlider').max = Math.max(0, total - 1);
  $('positionSlider').value = state.viewIndex;
  const playUse = $('playBtn').querySelector('use');
  playUse.setAttribute('href', state.playing ? '#i-pause' : '#i-play');
  for (let i = 0; i < thumbCards.length; i++) {
    thumbCards[i]?.classList.toggle('active', i === state.viewIndex);
  }
  const selText = getSelectedText();
  if (selText && state.frames.length) {
    const activeNow = state.viewIndex >= selText.startFrame && state.viewIndex <= selText.endFrame;
    $('editHint').innerHTML = activeNow
      ? '<svg><use href="#i-type"/></svg> متن را روی تصویر بکشید؛ دستگیره بنفش گوشه برای تغییر اندازه قلم است.'
      : `<svg><use href="#i-alert"/></svg> لایه متن انتخاب‌شده فقط در فریم‌های ${toPersianDigits(selText.startFrame + 1)} تا ${toPersianDigits(selText.endFrame + 1)} نمایش داده می‌شود.`;
  }
}

function syncAllControls() {
  const a = state.adjust;
  for (const key of ['brightness', 'contrast', 'saturate', 'hue', 'blur']) $(key).value = a[key];
  $('brightnessVal').textContent = a.brightness + '%';
  $('contrastVal').textContent = a.contrast + '%';
  $('saturateVal').textContent = a.saturate + '%';
  $('hueVal').textContent = a.hue + '°';
  $('blurVal').textContent = a.blur;
  document.querySelectorAll('[data-filter]').forEach(b => b.classList.toggle('active', b.dataset.filter === a.preset));

  $('fpsInput').value = state.fps;
  document.querySelectorAll('[data-speed]').forEach(b => b.classList.toggle('active', Math.abs(Number(b.dataset.speed) - state.fps / state.baseFps) < 0.05));
  $('trimStart').max = state.frames.length || 1;
  $('trimEnd').max = state.frames.length || 1;
  $('trimEnd').value = state.frames.length || 1;
  $('censorEndFrame').max = state.frames.length || 1;
  $('textEndFrame').max = state.frames.length || 1;
  $('sourceMeta').textContent = `${toPersianDigits(state.frames.length)} فریم • ${toPersianDigits(state.fps)} فریم/ثانیه • عرض ${toPersianDigits(state.fullW)}px`;
  updateExportWidthOptions();
  syncTextInspector();
  syncCensorControls();
  $('stopBrushBtn').hidden = !state.brushOn;
  $('brushToggleBtn').classList.toggle('active', state.brushOn);
  updateUndoButtons();
}

function renderLayerList() {
  const box = $('textLayerList');
  box.innerHTML = '';
  if (!state.texts.length) {
    box.innerHTML = '<div class="micro-hint">هنوز لایه متنی ندارید.</div>';
    return;
  }
  for (let i = state.texts.length - 1; i >= 0; i--) {
    const t = state.texts[i];
    const row = document.createElement('div');
    row.className = 'layer-item' + (t.id === state.selectedTextId ? ' active' : '');
    row.dataset.id = t.id;
    const name = document.createElement('span');
    name.className = 'layer-item-name';
    name.textContent = (t.text.trim().split('\n')[0].slice(0, 26) || `متن خالی ${toPersianDigits(state.texts.length - i)}`);
    name.title = t.text || 'متن خالی';
    row.appendChild(name);
    const eye = document.createElement('button');
    eye.title = t.hidden ? 'نمایش لایه' : 'پنهان کردن لایه';
    eye.innerHTML = `<svg><use href="#${t.hidden ? 'i-eye-off' : 'i-eye'}"/></svg>`;
    eye.addEventListener('click', e => {
      e.stopPropagation();
      pushHistory();
      t.hidden = !t.hidden;
      renderLayerList(); renderPreview(); scheduleThumbs();
    });
    row.appendChild(eye);
    row.addEventListener('click', () => {
      state.selectedTextId = t.id;
      state.selectedCensorId = null;
      renderLayerList();
      syncTextInspector();
      renderPreview();
      syncCensorControls();
    });
    box.appendChild(row);
  }
}

function syncTextInspector() {
  renderLayerList();
  const t = getSelectedText();
  $('textInspector').hidden = !t;
  if (!t) return;
  $('textContent').value = t.text;
  $('fontFamily').value = t.fontFamily;
  $('fontSize').value = t.fontSize;
  $('fontSizeVal').textContent = Math.round(t.fontSize);
  $('boldBtn').classList.toggle('active', !!t.bold);
  $('italicBtn').classList.toggle('active', !!t.italic);
  $('textColor').value = t.color;
  $('strokeColor').value = t.strokeColor;
  $('strokeToggle').checked = !!t.stroke;
  $('strokeWidth').value = t.strokeWidth;
  $('bgToggle').checked = !!t.bg;
  $('bgColor').value = t.bgColor;
  $('bgOpacity').value = Math.round((t.bgOpacity ?? 0.7) * 100);
  $('bgOpacityVal').textContent = Math.round((t.bgOpacity ?? 0.7) * 100) + '%';
  $('shadowToggle').checked = !!t.shadow;
  $('bgRounded').checked = t.bgRounded !== false;
  $('lineHeight').value = t.lineHeight;
  $('lineHeightVal').textContent = Number(t.lineHeight).toFixed(2);
  $('letterSpacing').value = t.letterSpacing || 0;
  $('letterSpacingVal').textContent = t.letterSpacing || 0;
  $('textRotation').value = t.rotation || 0;
  $('textRotationVal').textContent = (t.rotation || 0) + '°';
  $('textOpacity').value = Math.round((t.opacity ?? 1) * 100);
  $('textOpacityVal').textContent = Math.round((t.opacity ?? 1) * 100) + '%';
  $('textStartFrame').value = t.startFrame + 1;
  $('textEndFrame').value = Math.max(t.startFrame + 1, t.endFrame + 1);
  $('textStartFrame').max = state.frames.length || 1;
  $('textEndFrame').max = state.frames.length || 1;

  const preview = $('fontPreview');
  preview.style.fontFamily = `"${t.fontFamily}", sans-serif`;
  preview.style.fontWeight = t.bold ? '800' : '400';
  preview.style.fontStyle = t.italic ? 'italic' : 'normal';
  preview.textContent = t.text.trim() ? t.text.trim().slice(0, 32) : 'سلام دنیا! Sample 123';
  preview.style.color = t.color;

  document.querySelectorAll('#dirSeg button').forEach(b => b.classList.toggle('active', b.dataset.dir === t.direction));
  document.querySelectorAll('#alignSeg button').forEach(b => b.classList.toggle('active', b.dataset.align === t.align));
}

function updateTextLive(fn, thumbs = true) {
  const t = getSelectedText();
  if (!t) return;
  fn(t);
  syncTextInspector();
  renderPreview();
  if (thumbs) scheduleThumbs();
}

function addTextLayer(opts = {}) {
  if (!state.frames.length) return;
  pushHistory();
  const base = Math.min(state.crop.w, state.crop.h);
  const fontSize = opts.fontSize || clamp(Math.round(base * 0.11), 24, 96);
  const n = state.texts.length;
  const t = {
    id: uid(),
    text: opts.text ?? '',
    x: opts.x ?? 50,
    y: opts.y ?? [20, 50, 80, 32][n % 4],
    fontFamily: opts.fontFamily || 'Vazirmatn',
    fontSize,
    color: opts.color || '#ffffff',
    stroke: opts.stroke !== false,
    strokeColor: opts.strokeColor || '#000000',
    strokeWidth: Math.max(2, Math.round(fontSize * 0.13)),
    bg: !!opts.bg, bgColor: opts.bgColor || '#000000', bgOpacity: opts.bgOpacity ?? 0.7, bgRounded: true,
    shadow: opts.shadow !== false,
    bold: !!opts.bold, italic: false, align: 'center', direction: opts.direction || 'auto',
    lineHeight: 1.2, letterSpacing: 0, rotation: 0, opacity: 1, hidden: false,
    startFrame: 0, endFrame: state.frames.length - 1
  };
  state.texts.push(t);
  state.selectedTextId = t.id;
  state.selectedCensorId = null;
  state.activeToolTab = 'text';
  switchToolTab('text');
  syncTextInspector();
  syncCensorControls();
  renderPreview();
  scheduleThumbs();
  if (opts.focus) $('textContent').focus();
}

function applyStylePreset(key) {
  let t = getSelectedText();
  if (!t) {
    addTextLayer({ text: '' });
    t = getSelectedText();
  }
  pushHistory();
  const base = Math.min(state.crop.w, state.crop.h);
  if (key === 'meme') {
    Object.assign(t, { fontFamily: 'Vazirmatn', color: '#ffffff', stroke: true, strokeColor: '#000000', bold: true, bg: false, shadow: false, align: 'center', y: 16, fontSize: clamp(Math.round(base * 0.1), 24, 96), rotation: 0 });
    t.strokeWidth = Math.max(3, Math.round(t.fontSize * 0.14));
  } else if (key === 'subtitle') {
    Object.assign(t, { fontFamily: 'Vazirmatn', color: '#ffffff', stroke: false, bold: false, bg: true, bgColor: '#000000', bgOpacity: 0.72, shadow: false, align: 'center', y: 84, fontSize: clamp(Math.round(base * 0.072), 18, 72), rotation: 0 });
  } else if (key === 'neon') {
    Object.assign(t, { fontFamily: 'Changa', color: '#e9d5ff', stroke: true, strokeColor: '#7c3aed', bold: true, bg: false, shadow: true, y: 50, fontSize: clamp(Math.round(base * 0.11), 24, 100), rotation: -3 });
    t.strokeWidth = Math.max(2, Math.round(t.fontSize * 0.08));
  } else if (key === 'headline') {
    Object.assign(t, { fontFamily: 'Lalezar', color: '#ffe600', stroke: true, strokeColor: '#120c00', bold: false, bg: false, shadow: true, y: 18, fontSize: clamp(Math.round(base * 0.14), 28, 130), rotation: 0 });
    t.strokeWidth = Math.max(3, Math.round(t.fontSize * 0.12));
  }
  syncTextInspector();
  renderPreview();
  scheduleThumbs();
}

function syncCensorControls() {
  const c = getSelectedCensor();
  const ids = ['censorStrength', 'censorStartFrame', 'censorEndFrame'];
  ids.forEach(id => $(id).disabled = !c);
  document.querySelectorAll('[data-censor-mode]').forEach(b => {
    b.classList.toggle('active', c ? c.mode === b.dataset.censorMode : b.dataset.censorMode === 'blur');
  });
  $('censorStrength').value = c ? c.strength : 16;
  $('censorStrengthVal').textContent = toPersianDigits(c ? c.strength : 16);
  $('censorStartFrame').value = c ? c.startFrame + 1 : 1;
  $('censorEndFrame').value = c ? Math.max(c.startFrame + 1, c.endFrame + 1) : (state.frames.length || 1);
}

function addCensorBox() {
  pushHistory();
  const w = state.crop.w, h = state.crop.h;
  const c = { id: uid(), x: w * 0.34, y: h * 0.36, w: w * 0.32, h: h * 0.26, mode: 'blur', strength: 16, startFrame: 0, endFrame: state.frames.length - 1 };
  state.censors.push(c);
  state.selectedCensorId = c.id;
  state.selectedTextId = null;
  state.activeToolTab = 'image';
  switchToolTab('image');
  syncCensorControls();
  renderPreview();
  scheduleThumbs();
}

function updateExportWidthOptions() {
  const optOrig = $('exportWidth').querySelector('option[value="orig"]');
  if (optOrig) optOrig.textContent = `عرض فعلی (${toPersianDigits(state.crop.w)}px)`;
  const fixed = [320, 480, 640, 800].filter(w => w <= state.crop.w);
  const current = $('exportWidth').value;
  if (!current || current === 'orig') return;
  const def = fixed.length ? String(Math.max(...fixed)) : 'orig';
  if (![...$('exportWidth').options].some(o => o.value === current)) $('exportWidth').value = def;
}

function switchSourceTab(tab) {
  document.querySelectorAll('[data-source-tab]').forEach(b => {
    const on = b.dataset.sourceTab === tab;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  });
  $('linkPanel').hidden = tab !== 'link';
  $('filePanel').hidden = tab !== 'file';
  if (importAbort) importAbort.abort();
  $('urlStatus').hidden = true;
}

function switchToolTab(tab) {
  state.activeToolTab = tab;
  document.querySelectorAll('[data-tool-tab]').forEach(b => b.classList.toggle('active', b.dataset.toolTab === tab));
  $('panel-text').hidden = tab !== 'text';
  $('panel-image').hidden = tab !== 'image';
  $('panel-frames').hidden = tab !== 'frames';
  if (tab !== 'image' && state.cropMode) cancelCrop();
  drawOverlay();
}

// ---------- Thumbnails ----------
function scheduleThumbs() {
  if (!state.loaded) return;
  clearTimeout(thumbTimer);
  thumbTimer = setTimeout(renderThumbnails, 240);
}

function renderThumbnails() {
  if (!state.loaded) return;
  const token = ++thumbRenderToken;
  const timeline = $('timeline');
  const prevScroll = timeline.scrollLeft;
  const total = state.frames.length;
  const thumbW = 140, thumbH = Math.max(30, Math.round(thumbW * state.crop.h / state.crop.w));
  timeline.innerHTML = '';
  thumbCards = new Array(total);
  let i = 0;
  const buildBatch = () => {
    if (token !== thumbRenderToken) return;
    const end = Math.min(total, i + 18);
    const frag = document.createDocumentFragment();
    for (; i < end; i++) {
      const idx = i;
      const card = document.createElement('div');
      card.className = 'thumb-card' + (idx === state.viewIndex ? ' active' : '') + (state.checkedFrames.has(idx) ? ' checked' : '');
      const cv = document.createElement('canvas');
      cv.width = thumbW; cv.height = thumbH;
      const num = document.createElement('span');
      num.className = 'thumb-num';
      num.textContent = String(idx + 1);
      const check = document.createElement('span');
      check.className = 'thumb-check';
      check.textContent = state.checkedFrames.has(idx) ? '✓' : '';
      card.append(cv, num, check);
      card.addEventListener('click', e => {
        if (e.target.closest('.thumb-check')) {
          if (state.checkedFrames.has(idx)) state.checkedFrames.delete(idx);
          else state.checkedFrames.add(idx);
          card.classList.toggle('checked', state.checkedFrames.has(idx));
          check.textContent = state.checkedFrames.has(idx) ? '✓' : '';
          updateCheckedLabel();
        } else {
          state.viewIndex = idx;
          renderPreview();
        }
      });
      frag.appendChild(card);
      thumbCards[idx] = card;
    }
    timeline.appendChild(frag);
    timeline.scrollLeft = prevScroll;
    // Render thumbnail bitmaps in a separate frame to keep UI responsive.
    for (let k = end - Math.min(end, 18); k < end; k++) {
      const card = thumbCards[k];
      if (card) renderScene(card.querySelector('canvas').getContext('2d'), k, thumbW, thumbH);
    }
    if (i < total) setTimeout(buildBatch, 12);
  };
  buildBatch();
  updateCheckedLabel();
}

function updateCheckedLabel() {
  const n = [...state.checkedFrames].filter(i => i < state.frames.length).length;
  $('selectedFramesCount').textContent = n ? `${toPersianDigits(n)} فریم برای استخراج تیک خورده` : 'برای استخراج چندتایی، تیک فریم‌ها را بزنید';
}

// ---------- Import ----------
function showImportStatus(text, detail = '', progress = null, isError = false) {
  const box = $('urlStatus');
  box.hidden = false;
  box.classList.toggle('error', isError);
  $('urlStatusText').textContent = text;
  $('urlStatusDetail').textContent = detail;
  $('cancelImportBtn').hidden = isError || progress === null && !importAbort;
  const bar = $('importProgressBar');
  bar.classList.toggle('indeterminate', progress === null);
  bar.style.width = progress === null ? '' : `${Math.round(progress * 100)}%`;
}

function hideImportStatus() {
  $('urlStatus').hidden = true;
  $('urlStatusDetail').textContent = '';
}

function resetHistory() {
  undoStack = [];
  redoStack = [];
}

function loadIntoEditor(frames, fps, width, height, info, extraNote = '') {
  state.loaded = true;
  state.sourceName = info.name || 'media';
  state.sourceUrl = info.sourceUrl || '';
  state.frames = frames.map(f => ({ canvas: f.canvas, delay: f.delay || Math.round(1000 / fps), strokes: [] }));
  state.fullW = width; state.fullH = height;
  state.crop = { x: 0, y: 0, w: width, h: height };
  state.baseFps = clamp(Math.round(fps) || 15, 1, 50);
  state.fps = state.baseFps;
  state.texts = [];
  state.censors = [];
  state.adjust = { ...DEFAULT_ADJUST };
  state.selectedTextId = null;
  state.selectedCensorId = null;
  state.viewIndex = 0;
  state.playing = frames.length > 1;
  state.checkedFrames = new Set();
  state.cropMode = false;
  state.brushOn = false;
  lastExport = null;
  $('exportResult').hidden = true;
  $('cropActionBar').hidden = true;

  document.body.classList.add('has-media');
  $('workspace').hidden = false;
  $('sourceName').textContent = info.name || 'رسانه';
  $('sourceLink').hidden = !state.sourceUrl;
  if (state.sourceUrl) $('sourceLink').href = state.sourceUrl;
  hideImportStatus();
  resetHistory();

  fitStageToViewport();
  syncAllControls();
  // Prepare an empty selected text layer so typing starts immediately without baking placeholder text.
  state.texts.push({
    id: uid(), text: '', x: 50, y: 20, fontFamily: 'Vazirmatn',
    fontSize: clamp(Math.round(Math.min(width, height) * 0.11), 24, 96),
    color: '#ffffff', stroke: true, strokeColor: '#000000', strokeWidth: Math.max(2, Math.round(Math.min(width, height) * 0.014)),
    bg: false, bgColor: '#000000', bgOpacity: 0.7, bgRounded: true, shadow: true, bold: false, italic: false,
    align: 'center', direction: 'auto', lineHeight: 1.2, letterSpacing: 0, rotation: 0, opacity: 1, hidden: false,
    startFrame: 0, endFrame: state.frames.length - 1
  });
  state.selectedTextId = state.texts[0].id;
  switchToolTab('text');
  syncTextInspector();
  syncTransportUI();
  renderThumbnails();
  renderPreview();
  updateUndoButtons();

  $('importProgressBar').classList.add('indeterminate');
  if (extraNote) toast(extraNote, 'info', 5500);
  else toast(`آماده ویرایش شد (${toPersianDigits(frames.length)} فریم). برای نوشتن متن، در پنل «متن» تایپ کنید.`, 'success', 5000);
  setTimeout(() => $('workspace').scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
}

function isStaticHost() {
  return location.hostname.endsWith('github.io') || location.hostname === 'github.io';
}

function getBackendBase() {
  if (!isStaticHost()) return '';
  try { return (localStorage.getItem('giflab_backend_url') || '').trim().replace(/\/+$/, ''); }
  catch { return ''; }
}

function useBackendServer() {
  return !isStaticHost() || Boolean(getBackendBase());
}

function backendUrl(path) {
  const base = getBackendBase();
  const suffix = path.startsWith('/') ? path : '/' + path;
  return base ? `${base}${suffix}` : path;
}

function resolveBackendAsset(url) {
  if (!url || /^https?:\/\//i.test(url) || url.startsWith('blob:')) return url;
  const base = getBackendBase();
  const suffix = url.startsWith('/') ? url : '/' + url;
  return base ? `${base}${suffix}` : suffix;
}

async function handleImportUrl() {
  const url = $('socialUrl').value.trim();
  if (!url) { toast('لطفاً ابتدا لینک پست یا فایل را وارد کنید.', 'error'); $('socialUrl').focus(); return; }
  switchSourceTab('link');
  const controller = new AbortController();
  importAbort = controller;
  showImportStatus('در حال دریافت از شبکه اجتماعی...', url, null);
  const started = Date.now();
  const ticker = setInterval(() => {
    const sec = Math.round((Date.now() - started) / 1000);
    if (!controller.signal.aborted) $('urlStatusDetail').textContent = `زمان سپری‌شده: ${toPersianDigits(sec)} ثانیه — دریافت از X یا اینستاگرام ممکن است چند ده ثانیه طول بکشد.`;
  }, 1000);
  try {
    if (!useBackendServer()) {
      const desc = await importLinkDirectInBrowser(url, {
        signal: controller.signal,
        onProgress: text => { $('urlStatusText').textContent = text; }
      });
      $('urlStatusDetail').textContent = '';
      await loadFromRemoteDescriptor(desc);
    } else {
      const res = await fetch(backendUrl('/api/import-url'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
        signal: controller.signal
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data.error || 'دریافت لینک ناموفق بود.') + (data.detail ? `\n${data.detail}` : ''));
      data.url = resolveBackendAsset(data.url);
      $('urlStatusDetail').textContent = '';
      await loadFromRemoteDescriptor(data);
    }
  } catch (err) {
    if (err.name === 'AbortError') {
      showImportStatus('دریافت لینک لغو شد.', '', 0, true);
      $('cancelImportBtn').hidden = true;
    } else {
      const parts = String(err.message || err).split('\n');
      showImportStatus(parts[0], parts.slice(1).join(' '), 0, true);
      $('cancelImportBtn').hidden = true;
    }
  } finally {
    clearInterval(ticker);
    if (importAbort === controller) importAbort = null;
  }
}

async function loadFromRemoteDescriptor(data) {
  importAbort = new AbortController();
  showImportStatus('در حال آماده‌سازی رسانه دریافت‌شده...', data.name || '', null);
  if (data.isGif) {
    const mediaUrl = resolveBackendAsset(data.url);
    const buf = data.localBlob ? await data.localBlob.arrayBuffer() : await (await fetch(mediaUrl, { signal: importAbort.signal })).arrayBuffer();
    await nextPaint();
    const decoded = decodeGifBuffer(buf, 300);
    loadIntoEditor(decoded.frames, decoded.fps, decoded.width, decoded.height,
      { name: data.name || 'social.gif', sourceUrl: data.sourceUrl },
      decoded.sampled ? 'گیف بسیار طولانی بود؛ ۳۰۰ فریم منتخب برای ویرایش روان استخراج شد.' : '');
  } else {
    importAbort = null;
    const videoUrl = data.localBlob ? URL.createObjectURL(data.localBlob) : resolveBackendAsset(data.url);
    customObjectUrls.push(videoUrl);
    openVideoModal({ url: videoUrl, name: data.name || 'social-video.mp4', sourceUrl: data.sourceUrl, isRemote: true });
  }
  if (importAbort) importAbort = null;
}

async function handleLocalFile(file) {
  if (!file) return;
  switchSourceTab('file');
  const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name);
  const url = URL.createObjectURL(file);
  customObjectUrls.push(url);
  try {
    if (isGif) {
      importAbort = new AbortController();
      showImportStatus('در حال رمزگشایی فریم‌های GIF...', file.name, null);
      const buf = await file.arrayBuffer();
      await nextPaint();
      const decoded = decodeGifBuffer(buf, 300);
      loadIntoEditor(decoded.frames, decoded.fps, decoded.width, decoded.height,
        { name: file.name, sourceUrl: '' },
        decoded.sampled ? 'گیف طولانی بود؛ حداکثر ۳۰۰ فریم برای ویرایش روان انتخاب شد.' : '');
      importAbort = null;
    } else if (file.type.startsWith('video/') || /\.(mp4|webm|mov|mkv|avi)$/i.test(file.name)) {
      openVideoModal({ url, name: file.name, sourceUrl: '', isRemote: false });
    } else {
      toast('فرمت فایل پشتیبانی نمی‌شود. لطفاً فایل GIF یا ویدئو انتخاب کنید.', 'error');
    }
  } catch (err) {
    showImportStatus('خواندن فایل GIF ناموفق بود. فایل ممکن است خراب باشد.', String(err.message || ''), 0, true);
    importAbort = null;
  }
}

async function openVideoModal(info) {
  pendingVideo = info;
  if (!videoElement) {
    videoElement = document.createElement('video');
    videoElement.preload = 'auto';
    videoElement.muted = true;
    videoElement.playsInline = true;
  }
  showImportStatus('در حال خواندن مشخصات ویدئو...', info.name, null);
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('بارگذاری ویدئو بیش از حد طول کشید. لینک مستقیم فایل را امتحان کنید.')), 35000);
      videoElement.onloadedmetadata = () => { clearTimeout(timer); resolve(); };
      videoElement.onerror = () => { clearTimeout(timer); reject(new Error('مرورگر این فرمت ویدئو را نمی‌شناسد.')); };
      videoElement.src = info.url;
      videoElement.load();
    });
    const dur = videoElement.duration || 5;
    $('videoModalInfo').textContent = `ویدئو: ${videoElement.videoWidth}×${videoElement.videoHeight} پیکسل • طول کل ${dur.toFixed(1)} ثانیه`;
    $('videoStart').max = Math.max(0, dur - 0.5).toFixed(1);
    $('videoStart').value = '0';
    $('videoDuration').max = Math.min(20, dur).toFixed(1);
    $('videoDuration').value = Math.min(5, dur).toFixed(1);
    const vw = videoElement.videoWidth;
    $('videoWidth').value = vw >= 640 ? '480' : vw >= 480 ? '360' : '0';
    $('videoModal').hidden = false;
    $('urlStatus').hidden = true;
  } catch (err) {
    showImportStatus('امکان باز کردن ویدئو در مرورگر نبود.', String(err.message || ''), 0, true);
  }
}

async function startVideoExtraction() {
  if (!pendingVideo || !videoElement) return;
  const durTotal = videoElement.duration || 10;
  const start = clamp(Number($('videoStart').value) || 0, 0, Math.max(0, durTotal - 0.2));
  const duration = clamp(Number($('videoDuration').value) || 5, 0.5, Math.min(20, durTotal - start));
  const fps = clamp(Number($('videoFps').value) || 12, 1, 30);
  const width = Number($('videoWidth').value) || 0;
  const info = pendingVideo;
  pendingVideo = null;
  $('videoModal').hidden = true;
  const controller = new AbortController();
  importAbort = controller;
  showImportStatus('در حال استخراج فریم‌های ویدئو...', info.name, 0);
  try {
    const result = await extractVideoFrames(videoElement, { start, duration, fps, width }, (p, done, total) => {
      showImportStatus(`در حال استخراج فریم ${toPersianDigits(done)} از ${toPersianDigits(total)}`, info.name, p);
    }, controller.signal);
    loadIntoEditor(result.frames, result.fps, result.width, result.height, info);
  } catch (err) {
    if (err.name === 'AbortError') {
      showImportStatus('استخراج فریم‌ها لغو شد.', '', 0, true);
      $('cancelImportBtn').hidden = true;
    } else {
      showImportStatus('استخراج فریم از ویدئو با خطا مواجه شد.', String(err.message || ''), 0, true);
      $('cancelImportBtn').hidden = true;
    }
  } finally {
    if (importAbort === controller) importAbort = null;
  }
}

// ---------- Frame operations ----------
function applyFrameSequence(newFrames, oldIndices) {
  state.frames = newFrames;
  const posByOld = new Map();
  oldIndices.forEach((oldIdx, newIdx) => {
    if (!posByOld.has(oldIdx)) posByOld.set(oldIdx, []);
    posByOld.get(oldIdx).push(newIdx);
  });
  const remapList = list => {
    for (const item of list) {
      const positions = [];
      posByOld.forEach((positionsList, oldIdx) => {
        if (oldIdx >= item.startFrame && oldIdx <= item.endFrame) positions.push(...positionsList);
      });
      if (positions.length) {
        item.startFrame = Math.min(...positions);
        item.endFrame = Math.max(...positions);
      } else {
        item.startFrame = 0;
        item.endFrame = -1;
      }
    }
  };
  remapList(state.texts);
  remapList(state.censors);
  const nextChecked = new Set();
  oldIndices.forEach((oldIdx, newIdx) => { if (state.checkedFrames.has(oldIdx)) nextChecked.add(newIdx); });
  state.checkedFrames = nextChecked;
  state.viewIndex = clamp(state.viewIndex, 0, state.frames.length - 1);
}

function withFrameEdit(fn) {
  pushHistory();
  fn();
  fitStageToViewport();
  syncAllControls();
  renderPreview();
  scheduleThumbs();
}

function duplicateCurrentFrame() {
  if (!state.frames.length) return;
  const i = state.viewIndex;
  withFrameEdit(() => {
    const oldFrames = state.frames.slice();
    const f = oldFrames[i];
    const copy = { canvas: f.canvas, delay: f.delay, strokes: cloneJSON(f.strokes) };
    const next = oldFrames.slice();
    next.splice(i + 1, 0, copy);
    const seq = Array.from({ length: oldFrames.length }, (_, k) => k);
    seq.splice(i + 1, 0, i);
    applyFrameSequence(next, seq);
    state.viewIndex = i + 1;
  });
}

function deleteCurrentFrame() {
  if (state.frames.length <= 1) { toast('گیف باید حداقل یک فریم داشته باشد.', 'error'); return; }
  const i = state.viewIndex;
  withFrameEdit(() => {
    const next = state.frames.filter((_, k) => k !== i);
    const seq = Array.from({ length: state.frames.length }, (_, k) => k).filter(k => k !== i);
    applyFrameSequence(next, seq);
    state.viewIndex = Math.min(i, next.length - 1);
  });
}

function moveCurrentFrameForward() {
  const i = state.viewIndex;
  if (i >= state.frames.length - 1) { toast('این فریم در انتهای تایم‌لاین است.'); return; }
  withFrameEdit(() => {
    const next = state.frames.slice();
    [next[i], next[i + 1]] = [next[i + 1], next[i]];
    const seq = Array.from({ length: next.length }, (_, k) => k);
    [seq[i], seq[i + 1]] = [seq[i + 1], seq[i]];
    applyFrameSequence(next, seq);
    state.viewIndex = i + 1;
  });
}

function reverseAllFrames() {
  withFrameEdit(() => {
    const seq = Array.from({ length: state.frames.length }, (_, k) => state.frames.length - 1 - k);
    applyFrameSequence(state.frames.slice().reverse(), seq);
    state.viewIndex = 0;
  });
  toast('ترتیب فریم‌ها معکوس شد.');
}

function boomerangFrames() {
  if (state.frames.length < 2) return;
  withFrameEdit(() => {
    const oldCount = state.frames.length;
    const backIndices = [];
    for (let i = oldCount - 2; i >= 1; i--) backIndices.push(i);
    const seq = [...Array.from({ length: oldCount }, (_, k) => k), ...backIndices];
    applyFrameSequence(seq.map(k => state.frames[k]), seq);
  });
  toast('چرخه رفت‌وبرگشت ساخته شد.');
}

function trimFramesToRange() {
  const n = state.frames.length;
  let s = clamp((Number($('trimStart').value) || 1) - 1, 0, n - 1);
  let e = clamp((Number($('trimEnd').value) || n) - 1, 0, n - 1);
  if (s > e) [s, e] = [e, s];
  if (s === 0 && e === n - 1) { toast('بازه انتخابی کل فریم‌ها را شامل می‌شود.'); return; }
  withFrameEdit(() => {
    const seq = [];
    for (let k = s; k <= e; k++) seq.push(k);
    applyFrameSequence(seq.map(k => state.frames[k]), seq);
    state.viewIndex = 0;
  });
  toast('فریم‌های خارج از بازه حذف شدند.');
}

function setFrameCensorRange(type) {
  if (type === 'text') {
    const t = getSelectedText();
    if (!t) return;
    const s = clamp((Number($('textStartFrame').value) || 1) - 1, 0, state.frames.length - 1);
    const e = clamp((Number($('textEndFrame').value) || state.frames.length) - 1, 0, state.frames.length - 1);
    pushHistory();
    t.startFrame = Math.min(s, e);
    t.endFrame = Math.max(s, e);
    syncTextInspector(); renderPreview(); scheduleThumbs();
  } else {
    const c = getSelectedCensor();
    if (!c) return;
    const s = clamp((Number($('censorStartFrame').value) || 1) - 1, 0, state.frames.length - 1);
    const e = clamp((Number($('censorEndFrame').value) || state.frames.length) - 1, 0, state.frames.length - 1);
    pushHistory();
    c.startFrame = Math.min(s, e);
    c.endFrame = Math.max(s, e);
    syncCensorControls(); renderPreview(); scheduleThumbs();
  }
}

// ---------- Geometry ----------
function setCropRatio(str) {
  document.querySelectorAll('[data-crop-ratio]').forEach(b => b.classList.toggle('active', b.dataset.cropRatio === str));
  if (str === 'free') { cropRatioValue = null; state.cropAspect = null; return; }
  const [a, b] = str.split(':').map(Number);
  cropRatioValue = a / b;
  state.cropAspect = cropRatioValue;
  if (state.cropMode && state.cropDraft) {
    const d = state.cropDraft;
    const maxW = state.crop.w - d.x, maxH = state.crop.h - d.y;
    d.w = Math.min(maxW, maxH * cropRatioValue);
    d.h = d.w / cropRatioValue;
    drawOverlay();
  }
}

function startCrop() {
  state.cropMode = true;
  state.brushOn = false;
  state.cropDraft = {
    x: Math.round(state.crop.w * 0.08),
    y: Math.round(state.crop.h * 0.08),
    w: Math.round(state.crop.w * 0.84),
    h: Math.round(state.crop.h * 0.84)
  };
  setCropRatio(cropRatioValue ? document.querySelector('[data-crop-ratio].active')?.dataset.cropRatio || 'free' : 'free');
  $('cropActionBar').hidden = false;
  $('stopBrushBtn').hidden = true;
  $('overlay').style.cursor = 'crosshair';
  drawOverlay();
}

function applyCrop() {
  if (!state.cropMode || !state.cropDraft) return;
  const d = state.cropDraft;
  pushHistory();
  state.crop = {
    x: Math.round(state.crop.x + d.x),
    y: Math.round(state.crop.y + d.y),
    w: Math.max(16, Math.round(d.w)),
    h: Math.max(16, Math.round(d.h))
  };
  // Scale text/censor geometry only via ratios; base font sizes adapt slightly to smaller crop.
  state.cropMode = false;
  state.cropDraft = null;
  $('cropActionBar').hidden = true;
  $('overlay').style.cursor = 'default';
  fitStageToViewport();
  updateExportWidthOptions();
  renderPreview();
  scheduleThumbs();
}

function cancelCrop() {
  state.cropMode = false;
  state.cropDraft = null;
  $('cropActionBar').hidden = true;
  $('overlay').style.cursor = 'default';
  drawOverlay();
}

function resetCrop() {
  pushHistory();
  state.crop = { x: 0, y: 0, w: state.fullW, h: state.fullH };
  cancelCrop();
  fitStageToViewport();
  updateExportWidthOptions();
  renderPreview();
  scheduleThumbs();
}

function transformBaseCanvases(mode) {
  const hasStrokes = state.frames.some(f => f.strokes.length);
  pushHistory();
  state.frames = state.frames.map(f => {
    const src = f.canvas;
    let nw = src.width, nh = src.height;
    if (mode === 'rotate') { nw = src.height; nh = src.width; }
    const dst = makeCanvas(nw, nh);
    const ctx = dst.getContext('2d');
    if (mode === 'rotate') {
      ctx.translate(nw / 2, nh / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(src, -src.width / 2, -src.height / 2);
    } else {
      ctx.translate(nw, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(src, 0, 0);
    }
    return { ...f, canvas: dst };
  });
  state.fullW = state.frames[0].canvas.width;
  state.fullH = state.frames[0].canvas.height;
  state.crop = { x: 0, y: 0, w: state.fullW, h: state.fullH };
  if (hasStrokes) {
    state.frames = state.frames.map(f => ({ ...f, strokes: [] }));
    toast('ترسیم‌های تک‌فریم برای تطبیق با جهت جدید پاک شدند.');
  }
  cancelCrop();
  fitStageToViewport();
  syncAllControls();
  renderPreview();
  scheduleThumbs();
}

// ---------- Pointer Interaction ----------
function clientToOverlay(e) {
  const rect = $('overlay').getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) / rect.width * $('overlay').width,
    y: (e.clientY - rect.top) / rect.height * $('overlay').height
  };
}

function pointInText(layer, pt, W, H) {
  const m = measureLayer($('overlay').getContext('2d'), layer, W);
  const cx = W * layer.x / 100, cy = H * layer.y / 100;
  const rad = -(layer.rotation || 0) * Math.PI / 180;
  const dx = pt.x - cx, dy = pt.y - cy;
  const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
  const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
  return Math.abs(lx) <= m.boxW / 2 + 6 && Math.abs(ly) <= m.boxH / 2 + 6;
}

function isActiveAt(layer, idx) { return idx >= layer.startFrame && idx <= layer.endFrame && !layer.hidden; }

function onOverlayPointerDown(e) {
  if (!state.loaded || e.button !== 0) return;
  const pt = clientToOverlay(e);
  const ov = $('overlay');
  const W = ov.width, H = ov.height;
  const u = W / (ov.clientWidth || W);
  const hitR = 15 * u;

  if (state.brushOn) {
    e.preventDefault();
    state.playing = false;
    activeStroke = { color: $('brushColor').value, size: Number($('brushSize').value) || 14, points: [{ x: pt.x / state.crop.w, y: pt.y / state.crop.h }] };
    pointerAction = { type: 'brush' };
    ov.setPointerCapture(e.pointerId);
    renderPreview();
    return;
  }

  if (state.cropMode && state.cropDraft) {
    const d = state.cropDraft;
    if (Math.hypot(pt.x - (d.x + d.w), pt.y - (d.y + d.h)) <= hitR) {
      pointerAction = { type: 'crop-resize', orig: { ...d } };
    } else if (pt.x >= d.x && pt.x <= d.x + d.w && pt.y >= d.y && pt.y <= d.y + d.h) {
      pointerAction = { type: 'crop-move', start: pt, orig: { ...d } };
    } else return;
    ov.setPointerCapture(e.pointerId);
    return;
  }

  const st = getSelectedText();
  if (st && st.text.trim()) {
    const hp = getTextHandlePos(st, W, H);
    if (Math.hypot(pt.x - hp.x, pt.y - hp.y) <= hitR) {
      pointerAction = { type: 'text-resize', startDist: Math.max(10, Math.hypot(pt.x - hp.cx, pt.y - hp.cy)), startFont: st.fontSize, pushed: false };
      ov.setPointerCapture(e.pointerId);
      return;
    }
  }

  const textFirst = state.activeToolTab === 'text';
  const findCensor = () => {
    for (let i = state.censors.length - 1; i >= 0; i--) {
      const c = state.censors[i];
      if (!isActiveAt(c, state.viewIndex) && c.id !== state.selectedCensorId) continue;
      if (pt.x >= c.x && pt.x <= c.x + c.w && pt.y >= c.y && pt.y <= c.y + c.h) return c;
    }
    return null;
  };
  const findText = () => {
    for (let i = state.texts.length - 1; i >= 0; i--) {
      const t = state.texts[i];
      if (!t.text.trim() || (!isActiveAt(t, state.viewIndex) && t.id !== state.selectedTextId)) continue;
      if (pointInText(t, pt, W, H)) return t;
    }
    return null;
  };
  const foundT = textFirst ? findText() : findCensor() ? null : findText();
  const foundC = textFirst ? (foundT ? null : findCensor()) : findCensor();

  if (foundT) {
    state.selectedTextId = foundT.id;
    state.selectedCensorId = null;
    syncTextInspector(); syncCensorControls();
    pointerAction = { type: 'text-move', id: foundT.id, start: pt, origX: foundT.x, origY: foundT.y, moved: false };
  } else if (foundC) {
    state.selectedCensorId = foundC.id;
    state.selectedTextId = null;
    syncCensorControls(); renderLayerList();
    const c = foundC;
    const onHandle = Math.hypot(pt.x - (c.x + c.w), pt.y - (c.y + c.h)) <= hitR;
    pointerAction = onHandle
      ? { type: 'censor-resize', id: c.id, start: pt, orig: { ...c } }
      : { type: 'censor-move', id: c.id, start: pt, orig: { x: c.x, y: c.y } };
  } else {
    if (state.selectedTextId || state.selectedCensorId) {
      state.selectedTextId = null; state.selectedCensorId = null;
      syncTextInspector(); syncCensorControls();
    }
  }
  drawOverlay();
  ov.setPointerCapture(e.pointerId);
}

function onOverlayPointerMove(e) {
  if (!pointerAction) {
    if (!state.loaded) return;
    const pt = clientToOverlay(e);
    let cursor = 'default';
    if (state.brushOn || state.cropMode) cursor = 'crosshair';
    else {
      const sel = getSelectedText();
      if (sel && sel.text.trim()) {
        const hp = getTextHandlePos(sel, $('overlay').width, $('overlay').height);
        if (Math.hypot(pt.x - hp.x, pt.y - hp.y) < 14) cursor = 'nwse-resize';
      }
      if (cursor === 'default' && state.activeToolTab === 'text') {
        if (state.texts.some(t => t.text.trim() && isActiveAt(t, state.viewIndex) && pointInText(t, pt, $('overlay').width, $('overlay').height))) cursor = 'move';
      }
    }
    $('overlay').style.cursor = cursor;
    return;
  }

  const pt = clientToOverlay(e);
  const a = pointerAction;
  if (a.type === 'brush' && activeStroke) {
    const p = { x: clamp(pt.x / state.crop.w, 0, 1), y: clamp(pt.y / state.crop.h, 0, 1) };
    const last = activeStroke.points[activeStroke.points.length - 1];
    if (Math.hypot((p.x - last.x) * state.crop.w, (p.y - last.y) * state.crop.h) >= 2) activeStroke.points.push(p);
    renderPreview();
    return;
  }
  if (a.type === 'crop-move') {
    const d = state.cropDraft;
    d.x = clamp(a.orig.x + pt.x - a.start.x, 0, state.crop.w - d.w);
    d.y = clamp(a.orig.y + pt.y - a.start.y, 0, state.crop.h - d.h);
    drawOverlay();
    return;
  }
  if (a.type === 'crop-resize') {
    const d = state.cropDraft, orig = a.orig;
    let nw = clamp(pt.x - d.x, 24, state.crop.w - d.x);
    let nh = cropRatioValue ? nw / cropRatioValue : clamp(pt.y - d.y, 24, state.crop.h - d.y);
    if (cropRatioValue && nh > state.crop.h - d.y) { nh = state.crop.h - d.y; nw = nh * cropRatioValue; }
    d.w = nw; d.h = nh;
    drawOverlay();
    return;
  }

  if (a.type === 'text-move') {
    const t = state.texts.find(x => x.id === a.id);
    if (!t) return;
    if (!a.pushed && Math.hypot(pt.x - a.start.x, pt.y - a.start.y) > 3) { pushHistory(); a.pushed = true; }
    t.x = clamp(a.origX + (pt.x - a.start.x) / $('overlay').width * 100, 0, 100);
    t.y = clamp(a.origY + (pt.y - a.start.y) / $('overlay').height * 100, 0, 100);
    renderPreview();
  } else if (a.type === 'text-resize') {
    const t = getSelectedText();
    if (!t) return;
    const hp = getTextHandlePos(t, $('overlay').width, $('overlay').height);
    const dist = Math.hypot(pt.x - hp.cx, pt.y - hp.cy);
    if (!a.pushed) { pushHistory(); a.pushed = true; }
    t.fontSize = clamp(Math.round(a.startFont * (dist / a.startDist)), 10, 420);
    $('fontSize').value = t.fontSize;
    $('fontSizeVal').textContent = t.fontSize;
    renderPreview();
  } else if (a.type === 'censor-move') {
    const c = state.censors.find(x => x.id === a.id);
    if (!c) return;
    if (!a.pushed) { pushHistory(); a.pushed = true; }
    c.x = clamp(a.orig.x + pt.x - a.start.x, 0, state.crop.w - c.w);
    c.y = clamp(a.orig.y + pt.y - a.start.y, 0, state.crop.h - c.h);
    renderPreview();
  } else if (a.type === 'censor-resize') {
    const c = state.censors.find(x => x.id === a.id);
    if (!c) return;
    if (!a.pushed) { pushHistory(); a.pushed = true; }
    c.w = clamp(a.orig.w + pt.x - a.start.x, 12, state.crop.w - c.x);
    c.h = clamp(a.orig.h + pt.y - a.start.y, 12, state.crop.h - c.y);
    renderPreview();
  }
}

function onOverlayPointerUp(e) {
  if (!pointerAction) return;
  if (pointerAction.type === 'brush' && activeStroke) {
    const frame = state.frames[state.viewIndex];
    if (frame && activeStroke.points.length) {
      pushHistory();
      state.frames[state.viewIndex] = { ...frame, strokes: [...frame.strokes, activeStroke] };
      scheduleThumbs();
    }
    activeStroke = null;
    renderPreview();
  } else if (pointerAction.type === 'text-move' && pointerAction.pushed) {
    scheduleThumbs();
  } else if (pointerAction.type && pointerAction.type.startsWith('text-')) {
    renderLayerList();
  } else if (pointerAction.type && pointerAction.type.startsWith('censor-')) {
    scheduleThumbs();
  }
  try { $('overlay').releasePointerCapture(e.pointerId); } catch {}
  pointerAction = null;
}

// ---------- Export & Share ----------
function selectedExportWidth() {
  const v = $('exportWidth').value;
  return v === 'orig' ? state.crop.w : (Number(v) || state.crop.w);
}

function drawForExportCanvas(width, height, fillWhite = false) {
  const c = makeCanvas(width, height);
  const ctx = c.getContext('2d');
  if (fillWhite) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, width, height); }
  return c;
}

async function renderExportFrameBlob(i, width, height, signal) {
  if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
  const c = makeCanvas(width, height);
  renderScene(c.getContext('2d'), i, width, height);
  return canvasToBlob(c, 'image/png');
}

function getTargetMB() {
  const raw = Number($('targetSizeMB').value);
  const base = Number.isFinite(raw) && raw > 0 ? raw : 5;
  return clamp(base * ($('targetSizeUnit').value === 'KB' ? 1 / 1024 : 1), 0.03, 500);
}

function formatTargetSize(mb) {
  if (mb < 0.99) return `${toPersianDigits(Math.max(1, Math.round(mb * 1024)))} کیلوبایت`;
  return `${toPersianDigits(Number(mb.toFixed(2)))} مگابایت`;
}

function updateExportButtonLabel() {
  $('exportBtn').innerHTML = `<svg><use href="#i-spark"/></svg> ساخت ${state.exportFormat.toUpperCase()} با حجم ${formatTargetSize(getTargetMB())}`;
}

function syncTargetControls() {
  const mb = getTargetMB();
  document.querySelectorAll('[data-target-mb]').forEach(b => b.classList.toggle('active', Math.abs(Number(b.dataset.targetMb) - mb) < 0.0005));
  updateExportButtonLabel();
}

async function runExport(forcedFormat = null) {
  if (!state.loaded || exportBusy) return;
  const format = forcedFormat || state.exportFormat;
  state.playing = false;
  renderPreview();

  const outWidth = clamp(selectedExportWidth(), 32, 1920);
  const outHeight = Math.max(2, Math.round(outWidth * (state.crop.h / state.crop.w)));
  const meta = {
    format,
    fps: state.fps,
    width: outWidth,
    ratio: state.crop.h / state.crop.w,
    quality: state.quality,
    colors: Number($('colorsSelect').value) || 256,
    dither: $('ditherSelect').value || 'sierra2_4a',
    loop: $('loopToggle').checked,
    ultraGif: format === 'gif' && $('ultraGif').checked,
    smartCompress: true,
    targetSizeMB: getTargetMB()
  };

  await document.fonts.ready;
  await Promise.allSettled(state.texts.map(t => document.fonts.load(`${t.bold ? 800 : 400} ${Math.round(t.fontSize)}px "${t.fontFamily}"`, t.text || 'سلام Sample')));

  const controller = new AbortController();
  exportAbort = controller;
  exportBusy = true;
  $('exportProgress').hidden = false;
  $('exportResult').hidden = true;
  $('exportBtn').disabled = true;
  $('quickMp4Btn').disabled = true;
  $('exportBar').style.width = '2%';

  try {
    if (!useBackendServer()) {
      $('exportBar').classList.remove('indeterminate');
      const result = await exportMediaInBrowser({
        format, width: outWidth, height: outHeight, fps: state.fps,
        colors: meta.colors, loop: meta.loop, targetSizeMB: meta.targetSizeMB, quality: meta.quality,
        frames: state.frames,
        renderScene: (ctx, idx, w, h) => renderScene(ctx, idx, w, h),
        signal: controller.signal,
        onProgress: p => {
          if (p.percent) $('exportBar').style.width = `${Math.min(99, p.percent)}%`;
          $('exportProgressText').textContent = p.text || '';
        }
      });
      result.info.browserEncoded = format === 'gif';
      const resultFormat = result.format || format;
      const filename = `giflab-${Date.now().toString(36)}.${resultFormat}`;
      presentExportResult(result.info, result.blob, resultFormat, meta, filename);
      return;
    }

    const fd = new FormData();
    const total = state.frames.length;
    for (let i = 0; i < total; i++) {
      if (controller.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      const blob = await renderExportFrameBlob(i, outWidth, outHeight, controller.signal);
      fd.append('frames', blob, `frame_${String(i).padStart(5, '0')}.png`);
      const pct = ((i + 1) / total) * 82;
      $('exportBar').style.width = `${pct}%`;
      $('exportProgressText').textContent = `رندر فریم ${toPersianDigits(i + 1)} از ${toPersianDigits(total)}...`;
      if (i % 2 === 1) await new Promise(r => setTimeout(r, 0));
    }
    fd.append('meta', JSON.stringify(meta));
    $('exportBar').classList.add('indeterminate');
    $('exportBar').style.width = '';
    $('exportProgressText').textContent = `فشرده‌سازی دقیق تا رسیدن به حجم هدف (${formatTargetSize(meta.targetSizeMB)})...`;

    const res = await fetch(backendUrl('/api/export'), { method: 'POST', body: fd, signal: controller.signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'ساخت فایل خروجی با خطا مواجه شد.');
    $('exportProgressText').textContent = 'دریافت فایل نهایی...';
    const outUrl = resolveBackendAsset(data.url);
    const fileRes = await fetch(outUrl, { signal: controller.signal });
    if (!fileRes.ok) throw new Error('دریافت فایل خروجی از سرور ممکن نشد.');
    const blob = await fileRes.blob();
    const filename = `giflab-${Date.now().toString(36)}.${format}`;
    data.url = getBackendBase() ? outUrl : data.url;
    presentExportResult(data, blob, format, meta, filename);
  } catch (err) {
    if (err.name === 'AbortError') toast('ساخت فایل خروجی لغو شد.');
    else toast(err.message || 'خطا هنگام خروجی گرفتن.', 'error', 6500);
  } finally {
    exportBusy = false;
    exportAbort = null;
    $('exportProgress').hidden = true;
    $('exportBar').classList.remove('indeterminate');
    $('exportBtn').disabled = false;
    $('quickMp4Btn').disabled = false;
  }
}

function presentExportResult(data, blob, format, meta, filename) {
  if (lastExportBlobUrl) URL.revokeObjectURL(lastExportBlobUrl);
  lastExportBlobUrl = URL.createObjectURL(blob);
  lastExport = { blob, filename, info: data, format };

  const img = $('resultPreview'), vid = $('resultVideo');
  if (format === 'mp4' || format === 'webm') {
    img.hidden = true;
    vid.hidden = false;
    vid.src = lastExportBlobUrl;
    vid.play().catch(() => {});
  } else {
    vid.hidden = true;
    vid.pause();
    img.hidden = false;
    img.src = lastExportBlobUrl;
  }
  $('downloadResultBtn').href = lastExportBlobUrl;
  $('downloadResultBtn').download = filename;
  $('resultStats').textContent = `${format.toUpperCase()} • ${formatBytes(data.size)} • ${toPersianDigits(data.width)}×${toPersianDigits(data.height)} • ${toPersianDigits(data.fps)}fps`;
  const notice = $('resultNotice');
  const targetLabel = formatTargetSize(meta.targetSizeMB);
  notice.classList.toggle('warn', !data.underTarget);
  if (!data.underTarget) {
    notice.textContent = `حتی با حداکثر فشرده‌سازی حجم به ${formatBytes(data.size)} رسید و از سقف ${targetLabel} بالاتر است.`;
  } else if (data.staticWebp) {
    notice.textContent = 'در حالت اجرای کاملاً مرورگری، خروجی WebP به‌صورت تصویر استاتیک ساخته شد.';
  } else if (data.fallbackNote) {
    notice.textContent = data.fallbackNote;
  } else if (data.browserEncoded) {
    notice.textContent = `خروجی GIF در مرورگر ساخته شد: ${formatBytes(data.originalSize || data.size)} ← ${formatBytes(data.size)} (سقف انتخابی ${targetLabel}).`;
  } else if (format === 'gif' && meta.ultraGif && data.compressed) {
    notice.textContent = `بهینه‌سازی فوق‌سبک: حجم از ${formatBytes(data.originalSize || data.size)} به ${formatBytes(data.size)} رسید و زیر سقف ${targetLabel} ماند.`;
  } else if (data.compressed) {
    const pct = Math.round((data.targetRatio || 1) * 100);
    notice.textContent = `به حجم هدف رسید: ${formatBytes(data.size)} از ${targetLabel} (${toPersianDigits(pct)}٪ از سقف انتخابی)`;
  } else {
    notice.textContent = `حجم فایل ${formatBytes(data.size)} است و از سقف ${targetLabel} کمتر است — کیفیت اولیه حفظ شد.`;
  }
  $('exportResult').hidden = false;
  $('exportResult').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  toast(`فایل ${format.toUpperCase()} با حجم ${formatBytes(data.size)} آماده است.`, 'success');
  saveCurrentCreation(data, blob, filename, format);
}

function openShareFallback(blob, filename, mime, serverUrl, reasonText) {
  pendingShareFallback = { blob, filename, mime, serverUrl };
  $('shareFallbackReason').textContent = reasonText || 'پنجره اشتراک نیتیو مرورگر به دلیل محدودیت محیط فعلی باز نشد.';
  $('shareFallbackModal').hidden = false;
}

async function shareBlobWithNativeOS(blob, filename, mime, serverUrl = '') {
  const type = mime || blob.type || 'application/octet-stream';
  const file = new File([blob], filename, { type });

  if (window.isSecureContext && typeof navigator.share === 'function') {
    const payloads = [{ files: [file] }];
    if (type !== 'application/octet-stream') payloads.push({ files: [new File([blob], filename, { type: 'application/octet-stream' })] });
    for (const payload of payloads) {
      try {
        await navigator.share(payload);
        return;
      } catch (err) {
        if (err.name === 'AbortError') return; // کاربر پنجره نیتیو را بست.
        // امتحان فرمت عمومی فایل یا باز شدن مسیر جایگزین نیتیو.
      }
    }
    openShareFallback(blob, filename, type, serverUrl, 'مرورگر یا پنجره جاسازی‌شده فعلی اجازه فراخوانی مستقیم پنجره اشتراک سیستم‌عامل را نداد.');
    return;
  }

  const reason = !window.isSecureContext
    ? 'پنجره اشتراک نیتیو سیستم‌عامل فقط روی آدرس امن (localhost یا HTTPS) فعال می‌شود. برای فعال شدن کامل، برنامه را با http://localhost:4173 باز کنید.'
    : 'این مرورگر به پنل اشتراک نیتیو فایل‌ها دسترسی ندارد (مثلاً برخی نسخه‌های Firefox). از گزینه‌های نیتیو زیر استفاده کنید.';
  openShareFallback(blob, filename, type, serverUrl, reason);
}

async function shareLastResult() {
  if (!lastExport) { toast('ابتدا یک خروجی بسازید.'); return; }
  await shareBlobWithNativeOS(lastExport.blob, lastExport.filename, MIME_MAP[lastExport.format] || lastExport.blob.type, lastExport.info?.url || '');
}

async function revealOrDownloadFallback() {
  const p = pendingShareFallback;
  if (!p) return;
  $('shareFallbackModal').hidden = true;
  const match = String(p.serverUrl || '').match(/\/api\/output\/([^/]+)\/([^/]+)$/);
  if (match) {
    try {
      const r = await fetch(backendUrl(`/api/reveal/${match[1]}/${match[2]}`), { method: 'POST' });
      if (r.ok) {
        toast('پوشه فایل در سیستم باز شد و فایل انتخاب شد. روی آن راست‌کلیک و «اشتراک / Share» را بزنید تا پنجره نیتیو ویندوز باز شود.', 'success', 9000);
        return;
      }
    } catch {}
  }
  downloadBlob(p.blob, p.filename);
  toast('فایل در پوشه Downloads ذخیره شد. از آنجا راست‌کلیک و «اشتراک / Share» را بزنید یا مستقیم در پیام‌رسان پیوست کنید.', 'info', 9000);
}

// ---------- Local Creation History (IndexedDB) ----------
function closeHistoryPreview() {
  $('historyPreviewModal').hidden = true;
  $('historyPreviewBody').innerHTML = '';
  if (historyModalUrl) { URL.revokeObjectURL(historyModalUrl); historyModalUrl = null; }
  if (historyModalThumbUrl) { URL.revokeObjectURL(historyModalThumbUrl); historyModalThumbUrl = null; }
  historyPreviewItem = null;
}

async function saveCurrentCreation(data, blob, filename, format) {
  try {
    const frameCanvases = state.frames.map(f => f.canvas);
    const projectData = {
      version: 1, fullW: state.fullW, fullH: state.fullH,
      fps: state.fps, baseFps: state.baseFps,
      crop: cloneJSON(state.crop), adjust: cloneJSON(state.adjust),
      texts: cloneJSON(state.texts), censors: cloneJSON(state.censors),
      strokes: state.frames.map(f => cloneJSON(f.strokes)),
      viewIndex: state.viewIndex
    };
    const sourceName = state.sourceName || '';

    const thumbMaxW = 360;
    const thumbScale = thumbMaxW / Math.max(1, $('stage').width);
    const tc = makeCanvas(thumbMaxW, Math.max(2, Math.round($('stage').height * thumbScale)));
    tc.getContext('2d').drawImage($('stage'), 0, 0, tc.width, tc.height);
    const thumbBlob = await canvasToBlob(tc, 'image/jpeg', 0.82);

    // Store editable base frames unless their PNG set exceeds a safe browser quota budget.
    let frameBlobs = [];
    let totalFrameBytes = 0;
    let canKeepProject = true;
    for (let i = 0; i < frameCanvases.length; i++) {
      const b = await canvasToBlob(frameCanvases[i], 'image/png');
      totalFrameBytes += b.size;
      if (totalFrameBytes > 140 * 1024 * 1024) { canKeepProject = false; frameBlobs = []; break; }
      frameBlobs.push(b);
      if (i % 5 === 0) await new Promise(r => setTimeout(r, 0));
    }

    const customFonts = [];
    for (const t of projectData.texts) {
      if (customFontAssets.has(t.fontFamily) && !customFonts.some(c => c.family === t.fontFamily)) {
        const asset = customFontAssets.get(t.fontFamily);
        customFonts.push({ family: t.fontFamily, label: asset.label, blob: asset.blob });
      }
    }

    let record = {
      id: uid(), createdAt: Date.now(), filename, format,
      mime: MIME_MAP[format] || blob.type, blob, thumbBlob,
      size: data.size, width: data.width, height: data.height, fps: data.fps,
      sourceName, serverUrl: data.url,
      editable: canKeepProject,
      project: canKeepProject ? projectData : null,
      frameBlobs: canKeepProject ? frameBlobs : null,
      customFonts
    };
    try {
      await putCreation(record);
    } catch (quotaErr) {
      if (!canKeepProject) throw quotaErr;
      record = { ...record, editable: false, project: null, frameBlobs: null };
      await putCreation(record);
    }
    await refreshHistoryUI();
  } catch (err) {
    toast('ذخیره خودکار در مرورگر کامل نشد؛ ممکن است فضای ذخیره‌سازی مرورگر پر باشد.', 'info', 6000);
  }
}

async function refreshHistoryUI() {
  const seq = ++historyRenderSeq;
  try {
    const items = await listCreations();
    if (seq !== historyRenderSeq) return;
    historyCache = items;
    closeHistoryPreview();
    historyUrls.forEach(u => URL.revokeObjectURL(u));
    historyUrls = [];

    $('historyCountBadge').hidden = items.length === 0;
    $('historyCountBadge').textContent = toPersianDigits(items.length);
    $('historyEmpty').hidden = items.length > 0;
    $('clearHistoryBtn').disabled = items.length === 0;

    const grid = $('historyGrid');
    grid.innerHTML = '';
    for (const item of items) {
      const thumbUrl = item.thumbBlob ? URL.createObjectURL(item.thumbBlob) : '';
      if (thumbUrl) historyUrls.push(thumbUrl);

      const card = document.createElement('article');
      card.className = 'history-card';
      const thumbBtn = document.createElement('button');
      thumbBtn.className = 'history-thumb-btn';
      thumbBtn.type = 'button';
      thumbBtn.title = 'مشاهده پیش‌نمایش متحرک';
      thumbBtn.addEventListener('click', () => openHistoryPreview(item));
      if (thumbUrl) {
        const img = document.createElement('img');
        img.src = thumbUrl; img.alt = '';
        thumbBtn.appendChild(img);
      }
      const tag = document.createElement('span');
      tag.className = 'history-format-tag';
      tag.textContent = String(item.format || 'gif').toUpperCase();
      thumbBtn.appendChild(tag);
      const editTag = document.createElement('span');
      editTag.className = 'history-editable-tag' + (item.editable ? '' : ' no');
      editTag.textContent = item.editable ? 'قابل ویرایش' : 'فایل خروجی';
      thumbBtn.appendChild(editTag);

      const body = document.createElement('div');
      body.className = 'history-card-body';
      const name = document.createElement('div');
      name.className = 'history-card-name';
      name.textContent = item.filename || 'giflab-output';
      name.title = item.sourceName || item.filename;
      const meta = document.createElement('div');
      meta.className = 'history-card-meta';
      const dateStr = new Date(item.createdAt).toLocaleString('fa-IR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      meta.innerHTML = `<span>${dateStr}</span><span>${formatBytes(item.size)}</span>`;

      const actions = document.createElement('div');
      actions.className = 'history-card-actions';
      const editBtn = document.createElement('button');
      editBtn.className = 'primary-btn edit-history-btn';
      editBtn.type = 'button';
      editBtn.textContent = 'ویرایش مجدد';
      editBtn.disabled = !item.editable;
      if (!item.editable) editBtn.title = 'برای این خروجی فقط فایل نهایی ذخیره شده است.';
      editBtn.addEventListener('click', () => restoreCreationToEditor(item));

      const makeIcon = (icon, title, handler) => {
        const b = document.createElement('button');
        b.className = 'icon-btn';
        b.type = 'button';
        b.title = title;
        b.innerHTML = `<svg><use href="#${icon}"/></svg>`;
        b.addEventListener('click', handler);
        return b;
      };
      actions.append(
        editBtn,
        makeIcon('i-share', 'اشتراک نیتیو سیستم‌عامل', () => shareBlobWithNativeOS(item.blob, item.filename, item.mime, item.serverUrl)),
        makeIcon('i-download', 'دانلود خروجی', () => downloadBlob(item.blob, item.filename)),
        makeIcon('i-trash', 'حذف از تاریخچه', async () => {
          try { await removeCreation(item.id); await refreshHistoryUI(); toast('مورد انتخابی از تاریخچه حذف شد.'); }
          catch { toast('حذف مورد از حافظه مرورگر انجام نشد.', 'error'); }
        })
      );
      body.append(name, meta, actions);
      card.append(thumbBtn, body);
      grid.appendChild(card);
    }

    if (navigator.storage?.estimate) {
      navigator.storage.estimate().then(est => {
        if (est.usage) $('storageUsageLabel').textContent = `فضای مصرفی مرورگر: حدود ${formatBytes(est.usage)}.`;
      }).catch(() => {});
    }
  } catch {
    $('historyEmpty').textContent = 'ذخیره‌سازی محلی مرورگر (IndexedDB) در این حالت در دسترس نیست.';
    $('historyEmpty').hidden = false;
  }
}

function openHistoryPreview(item) {
  closeHistoryPreview();
  historyPreviewItem = item;
  historyModalUrl = URL.createObjectURL(item.blob);
  $('historyPreviewTitle').textContent = item.filename || 'پیش‌نمایش خروجی';
  const body = $('historyPreviewBody');
  body.innerHTML = '';
  if (item.format === 'mp4' || item.format === 'webm') {
    const v = document.createElement('video');
    v.src = historyModalUrl;
    v.controls = true; v.loop = true; v.playsInline = true;
    if (item.thumbBlob) {
      historyModalThumbUrl = URL.createObjectURL(item.thumbBlob);
      v.poster = historyModalThumbUrl;
    }
    body.appendChild(v);
  } else {
    const img = document.createElement('img');
    img.src = historyModalUrl;
    img.alt = item.filename || 'preview';
    body.appendChild(img);
  }
  $('historyModalDownloadBtn').href = historyModalUrl;
  $('historyModalDownloadBtn').download = item.filename || 'giflab-output';
  $('historyPreviewModal').hidden = false;
}

async function blobToFrameCanvas(blob) {
  if (window.createImageBitmap) {
    const bmp = await createImageBitmap(blob);
    const c = makeCanvas(bmp.width, bmp.height);
    c.getContext('2d').drawImage(bmp, 0, 0);
    bmp.close?.();
    return c;
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { const c = makeCanvas(img.width, img.height); c.getContext('2d').drawImage(img, 0, 0); URL.revokeObjectURL(url); resolve(c); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Decode failed')); };
    img.src = url;
  });
}

async function restoreCreationToEditor(item) {
  if (!item?.editable || !item.frameBlobs?.length || !item.project) {
    toast('برای این مورد نسخه لایه‌ها ذخیره نشده است؛ فایل خروجی را می‌توانید دانلود کنید.', 'error');
    return;
  }
  const p = item.project;
  closeHistoryPreview();
  toast('در حال باز کردن پروژه با لایه‌ها و تنظیمات قبلی...');
  try {
    for (const cf of item.customFonts || []) {
      try {
        let alreadyLoaded = false;
        for (const f of document.fonts) { if (f.family.replace(/["']/g, '') === cf.family) { alreadyLoaded = true; break; } }
        if (!alreadyLoaded) {
          const face = new FontFace(cf.family, await cf.blob.arrayBuffer());
          await face.load();
          document.fonts.add(face);
        }
        customFontAssets.set(cf.family, { label: cf.label, blob: cf.blob });
        if (![...$('fontFamily').options].some(o => o.value === cf.family)) {
          const opt = document.createElement('option');
          opt.value = cf.family;
          opt.textContent = 'فونت من: ' + cf.label;
          $('fontFamily').querySelector('optgroup')?.appendChild(opt);
        }
      } catch {}
    }

    const canvases = [];
    for (let i = 0; i < item.frameBlobs.length; i++) {
      canvases.push(await blobToFrameCanvas(item.frameBlobs[i]));
      if (i % 6 === 0) await new Promise(r => setTimeout(r, 0));
    }
    const loadedFrames = canvases.map((canvas, i) => ({ canvas, delay: Math.round(1000 / (p.fps || 15)), strokes: cloneJSON(p.strokes?.[i] || []) }));
    loadIntoEditor(loadedFrames, p.fps || 15, p.fullW || canvases[0].width, p.fullH || canvases[0].height,
      { name: item.sourceName || item.filename, sourceUrl: '' }, '');

    state.fullW = p.fullW || canvases[0].width;
    state.fullH = p.fullH || canvases[0].height;
    state.crop = p.crop ? { ...p.crop } : { x: 0, y: 0, w: state.fullW, h: state.fullH };
    state.frames = loadedFrames.map((f, i) => ({ canvas: f.canvas, delay: f.delay, strokes: cloneJSON(p.strokes?.[i] || []) }));
    state.fps = p.fps || state.fps;
    state.baseFps = p.baseFps || state.fps;
    state.texts = cloneJSON(p.texts || []);
    state.censors = cloneJSON(p.censors || []);
    state.adjust = { ...DEFAULT_ADJUST, ...(p.adjust || {}) };
    state.viewIndex = clamp(p.viewIndex || 0, 0, state.frames.length - 1);
    state.selectedTextId = state.texts[state.texts.length - 1]?.id || null;
    state.selectedCensorId = null;
    state.playing = state.frames.length > 1;
    resetHistory();
    fitStageToViewport();
    syncAllControls();
    switchToolTab('text');
    renderPreview();
    renderThumbnails();
    toast('پروژه با متن، لایه‌ها، فیلتر و فریم‌های ویرایش‌شده برای ویرایش مجدد باز شد.', 'success', 6000);
  } catch (err) {
    toast('بازیابی پروژه کامل نشد؛ می‌توانید فایل خروجی ذخیره‌شده را دانلود کنید.', 'error');
  }
}

async function downloadCurrentStill() {
  if (!state.loaded) return;
  const mime = $('stillFormat').value || 'image/png';
  const w = clamp(selectedExportWidth(), 32, 1920);
  const h = Math.round(w * state.crop.h / state.crop.w);
  const c = makeCanvas(w, h);
  if (mime === 'image/jpeg') { c.getContext('2d').fillStyle = '#ffffff'; c.getContext('2d').fillRect(0, 0, w, h); }
  renderScene(c.getContext('2d'), state.viewIndex, w, h);
  const blob = await canvasToBlob(c, mime, 0.95);
  const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png';
  downloadBlob(blob, `giflab-frame-${state.viewIndex + 1}.${ext}`);
  toast('تصویر فریم فعلی دانلود شد.', 'success');
}

function clipboardReady() {
  if (navigator.clipboard && navigator.clipboard.write && window.ClipboardItem && window.isSecureContext) return true;
  toast('کپی در کلیپ‌برد به localhost یا HTTPS و مرورگر به‌روز (Chrome / Edge) نیاز دارد.', 'error', 6500);
  return false;
}

function handleClipboardError(err) {
  if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
    toast('مجوز کلیپ‌برد داده نشد. در پیام مجوز مرورگر روی Allow بزنید و مطمئن شوید برنامه را با آدرس localhost باز کرده‌اید.', 'error', 8000);
  } else {
    toast('کپی در کلیپ‌برد انجام نشد: ' + (err?.message || 'فرمت توسط مرورگر پشتیبانی نمی‌شود.'), 'error', 6000);
  }
}

async function writeCurrentFramePngToClipboard() {
  await document.fonts.ready;
  const w = clamp(selectedExportWidth(), 32, 1920);
  const h = Math.max(2, Math.round(w * state.crop.h / state.crop.w));
  const c = makeCanvas(w, h);
  renderScene(c.getContext('2d'), state.viewIndex, w, h);
  const png = await canvasToBlob(c, 'image/png');
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
}

async function copyCurrentFrameToClipboard() {
  if (!state.loaded || !clipboardReady()) return;
  const btn = $('copyStillBtn');
  btn.disabled = true;
  try {
    await writeCurrentFramePngToClipboard();
    toast('تصویر فریم فعلی (با متن و همه ویرایش‌ها) به‌صورت PNG کپی شد. با Ctrl+V الصاق کنید.', 'success', 6500);
  } catch (err) {
    handleClipboardError(err);
  } finally {
    btn.disabled = false;
  }
}

async function copyExportToClipboard() {
  if (!lastExport) { toast('ابتدا خروجی بسازید تا فایل آماده کپی شود.', 'error'); return; }
  if (!clipboardReady()) return;
  const btn = $('copyResultBtn');
  btn.disabled = true;
  try {
    const format = lastExport.format;
    if (format === 'gif' || format === 'webp') {
      const mime = MIME_MAP[format];
      const canWriteType = typeof ClipboardItem.supports !== 'function' || ClipboardItem.supports(mime);
      if (canWriteType) {
        try {
          const nativeBlob = new Blob([lastExport.blob], { type: mime });
          await navigator.clipboard.write([new ClipboardItem({ [mime]: nativeBlob })]);
          toast('فایل خروجی متحرک کامل در کلیپ‌برد کپی شد. با Ctrl+V الصاق کنید.', 'success');
          return;
        } catch {
          // Most Chromium builds reject animated image clipboard types; fall back to PNG below.
        }
      }
    }
    await writeCurrentFramePngToClipboard();
    if (format === 'gif') {
      toast('مرورگر کپی مستقیم GIF متحرک در کلیپ‌برد را پشتیبانی نکرد؛ تصویر فریم فعلی (PNG) کپی شد. برای ارسال گیف متحرک از «دانلود» یا «اشتراک» استفاده کنید.', 'info', 9000);
    } else if (format === 'webp') {
      toast('تصویر فریم فعلی به‌صورت PNG در کلیپ‌برد کپی شد.', 'success');
    } else {
      toast('مرورگر کپی مستقیم فایل ویدئو در کلیپ‌برد را ندارد؛ تصویر فریم فعلی (PNG) کپی شد. برای کپی ویدئو فایل را دانلود کنید.', 'info', 9000);
    }
  } catch (err) {
    handleClipboardError(err);
  } finally {
    btn.disabled = false;
  }
}

async function extractFramesZip(mode) {
  if (!state.loaded || state.frames.length === 0) return;
  const indices = mode === 'all'
    ? state.frames.map((_, i) => i)
    : [...state.checkedFrames].filter(i => i >= 0 && i < state.frames.length).sort((a, b) => a - b);
  if (!indices.length) { toast('ابتدا تیک فریم‌های دلخواه را از تایم‌لاین بزنید.', 'error'); return; }
  const zip = new JSZip();
  const w = clamp(selectedExportWidth(), 32, 1280);
  const h = Math.round(w * state.crop.h / state.crop.w);
  toast(`در حال ساخت ZIP شامل ${toPersianDigits(indices.length)} تصویر...`);
  await nextPaint();
  for (let k = 0; k < indices.length; k++) {
    const i = indices[k];
    const c = makeCanvas(w, h);
    renderScene(c.getContext('2d'), i, w, h);
    const blob = await canvasToBlob(c, 'image/png');
    zip.file(`frame_${String(i + 1).padStart(4, '0')}.png`, blob);
    if (k % 4 === 0) await new Promise(r => setTimeout(r, 0));
  }
  const out = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 3 } });
  downloadBlob(out, `giflab-frames-${mode}.zip`);
  toast('فایل ZIP فریم‌ها آماده و دانلود شد.', 'success');
}

// ---------- Events ----------
function bindEvents() {
  // Source tabs and upload
  document.querySelectorAll('[data-source-tab]').forEach(b => b.addEventListener('click', () => switchSourceTab(b.dataset.sourceTab)));
  $('pasteBtn').addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) throw new Error('empty');
      $('socialUrl').value = text.trim();
      toast('لینک از کلیپ‌بورد الصاق شد.');
    } catch { toast('دسترسی به کلیپ‌بورد داده نشد؛ با Ctrl+V لینک را بچسبانید.', 'error'); $('socialUrl').focus(); }
  });
  $('fetchBtn').addEventListener('click', handleImportUrl);
  $('saveBackendUrlBtn').addEventListener('click', () => {
    const raw = $('customBackendUrl').value.trim().replace(/\/+$/, '');
    if (raw && !/^https?:\/\//i.test(raw)) { toast('آدرس سرور باید با http:// یا https:// شروع شود.', 'error'); return; }
    try { localStorage.setItem('giflab_backend_url', raw); } catch {}
    toast(raw ? `سرور کمکی متصل شد: ${raw}` : 'حالت اجرای کاملاً مرورگری فعال شد.', 'success');
  });
  $('socialUrl').addEventListener('keydown', e => { if (e.key === 'Enter') handleImportUrl(); });
  $('cancelImportBtn').addEventListener('click', () => { if (importAbort) importAbort.abort(); });
  $('chooseFileBtn').addEventListener('click', e => { e.stopPropagation(); $('fileInput').click(); });
  $('dropZone').addEventListener('click', e => { if (!e.target.closest('button')) $('fileInput').click(); });
  $('dropZone').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') $('fileInput').click(); });
  $('fileInput').addEventListener('change', e => { handleLocalFile(e.target.files[0]); e.target.value = ''; });
  ['dragenter', 'dragover'].forEach(ev => $('dropZone').addEventListener(ev, e => { e.preventDefault(); $('dropZone').classList.add('dragover'); }));
  ['dragleave', 'drop'].forEach(ev => $('dropZone').addEventListener(ev, e => { e.preventDefault(); $('dropZone').classList.remove('dragover'); }));
  $('dropZone').addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) handleLocalFile(f); });
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => e.preventDefault());

  // Guide & header
  $('guideBtn').addEventListener('click', () => { $('guidePanel').hidden = !$('guidePanel').hidden; });
  $('historyNavBtn').addEventListener('click', () => {
    $('historySection').scrollIntoView({ behavior: 'smooth', block: 'start' });
    refreshHistoryUI();
  });
  $('refreshHistoryBtn').addEventListener('click', () => refreshHistoryUI());
  $('clearHistoryBtn').addEventListener('click', async () => {
    if (!historyCache.length) return;
    if (!window.confirm('همه خروجی‌ها و پروژه‌های ذخیره‌شده در این مرورگر حذف شوند؟ این عمل قابل بازگشت نیست.')) return;
    try {
      await clearCreations();
      await refreshHistoryUI();
      toast('تاریخچه آخرین ساخته‌ها پاک شد.', 'success');
    } catch { toast('پاک‌سازی تاریخچه انجام نشد.', 'error'); }
  });
  $('closeHistoryPreviewBtn').addEventListener('click', closeHistoryPreview);
  $('historyPreviewModal').addEventListener('click', e => { if (e.target === $('historyPreviewModal')) closeHistoryPreview(); });
  $('historyModalShareBtn').addEventListener('click', () => {
    if (historyPreviewItem) shareBlobWithNativeOS(historyPreviewItem.blob, historyPreviewItem.filename, historyPreviewItem.mime, historyPreviewItem.serverUrl);
  });
  $('closeShareFallbackBtn').addEventListener('click', () => { $('shareFallbackModal').hidden = true; });
  $('shareFallbackModal').addEventListener('click', e => { if (e.target === $('shareFallbackModal')) $('shareFallbackModal').hidden = true; });
  $('shareOpenTabBtn').addEventListener('click', () => {
    $('shareFallbackModal').hidden = true;
    window.open(location.origin + '/#historySection', '_blank', 'noopener');
    toast('در تب جدید به بخش «آخرین ساخته‌های شما» بروید و دکمه اشتراک همان خروجی را بزنید.', 'info', 7000);
  });
  $('shareRevealFileBtn').addEventListener('click', revealOrDownloadFallback);
  $('newMediaBtn').addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (!state.loaded) switchSourceTab('link');
  });
  $('undoBtn').addEventListener('click', undo);
  $('redoBtn').addEventListener('click', redo);

  // Video modal
  $('closeVideoModalBtn').addEventListener('click', () => { pendingVideo = null; $('videoModal').hidden = true; hideImportStatus(); });
  $('startVideoExtractBtn').addEventListener('click', startVideoExtraction);

  // Tool tabs
  document.querySelectorAll('[data-tool-tab]').forEach(b => b.addEventListener('click', () => switchToolTab(b.dataset.toolTab)));

  // Text editor
  $('addTextBtn').addEventListener('click', () => addTextLayer({ focus: true }));
  document.querySelectorAll('[data-style-preset]').forEach(b => b.addEventListener('click', () => applyStylePreset(b.dataset.stylePreset)));
  $('textContent').addEventListener('focus', pushHistory);
  $('textContent').addEventListener('input', e => updateTextLive(t => { t.text = e.target.value; }));
  $('textContent').addEventListener('change', () => scheduleThumbs());
  $('fontFamily').addEventListener('change', e => updateTextLive(t => { t.fontFamily = e.target.value; }));
  $('uploadFontBtn').addEventListener('click', () => $('fontUploadInput').click());
  $('fontUploadInput').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    const t = getSelectedText();
    if (!f || !t) { toast('ابتدا یک لایه متن انتخاب کنید.'); return; }
    try {
      const buf = await f.arrayBuffer();
      const family = 'UserFont_' + Date.now().toString(36);
      const face = new FontFace(family, buf);
      await face.load();
      document.fonts.add(face);
      customFontLabels[family] = f.name.replace(/\.[^.]+$/, '');
      customFontAssets.set(family, { label: customFontLabels[family], blob: new Blob([buf]) });
      const opt = document.createElement('option');
      opt.value = family;
      opt.textContent = 'فونت من: ' + customFontLabels[family];
      const og = $('fontFamily').querySelector('optgroup') || $('fontFamily');
      og.appendChild(opt);
      pushHistory();
      t.fontFamily = family;
      syncTextInspector(); renderPreview(); scheduleThumbs();
      toast('فونت شما بارگذاری شد و روی لایه اعمال شد.', 'success');
    } catch { toast('فایل فونت معتبر نیست (TTF / OTF / WOFF2).', 'error'); }
  });

  $('fontSize').addEventListener('pointerdown', pushHistory);
  $('fontSize').addEventListener('input', e => {
    const v = Number(e.target.value);
    $('fontSizeVal').textContent = v;
    updateTextLive(t => {
      const ratio = v / Math.max(1, t.fontSize);
      t.fontSize = v;
      t.strokeWidth = Math.max(1, Math.round(t.strokeWidth * ratio));
      $('strokeWidth').value = t.strokeWidth;
    });
  });

  $('boldBtn').addEventListener('click', () => { pushHistory(); updateTextLive(t => t.bold = !t.bold); });
  $('italicBtn').addEventListener('click', () => { pushHistory(); updateTextLive(t => t.italic = !t.italic); });
  document.querySelectorAll('#dirSeg button').forEach(b => b.addEventListener('click', () => { pushHistory(); updateTextLive(t => t.direction = b.dataset.dir); }));
  document.querySelectorAll('#alignSeg button').forEach(b => b.addEventListener('click', () => { pushHistory(); updateTextLive(t => t.align = b.dataset.align); }));
  document.querySelectorAll('[data-color]').forEach(b => b.addEventListener('click', () => { pushHistory(); updateTextLive(t => t.color = b.dataset.color); }));
  $('textColor').addEventListener('focus', pushHistory);
  $('textColor').addEventListener('input', e => updateTextLive(t => t.color = e.target.value, false));
  $('strokeColor').addEventListener('focus', pushHistory);
  $('strokeColor').addEventListener('input', e => updateTextLive(t => t.strokeColor = e.target.value, false));
  $('strokeToggle').addEventListener('change', e => { pushHistory(); updateTextLive(t => t.stroke = e.target.checked); });
  $('strokeWidth').addEventListener('pointerdown', pushHistory);
  $('strokeWidth').addEventListener('input', e => updateTextLive(t => t.strokeWidth = Number(e.target.value), false));
  document.querySelectorAll('[data-pos]').forEach(b => b.addEventListener('click', () => {
    pushHistory();
    const map = { top: 16, center: 50, bottom: 84 };
    updateTextLive(t => t.y = map[b.dataset.pos]);
  }));

  $('bgToggle').addEventListener('change', e => { pushHistory(); updateTextLive(t => t.bg = e.target.checked); });
  $('bgColor').addEventListener('focus', pushHistory);
  $('bgColor').addEventListener('input', e => updateTextLive(t => t.bgColor = e.target.value, false));
  $('bgOpacity').addEventListener('pointerdown', pushHistory);
  $('bgOpacity').addEventListener('input', e => {
    $('bgOpacityVal').textContent = e.target.value + '%';
    updateTextLive(t => t.bgOpacity = Number(e.target.value) / 100, false);
  });
  $('shadowToggle').addEventListener('change', e => { pushHistory(); updateTextLive(t => t.shadow = e.target.checked); });
  $('bgRounded').addEventListener('change', e => { pushHistory(); updateTextLive(t => t.bgRounded = e.target.checked); });

  const bindTextSlider = (id, field, valId, formatFn, scaleFn = v => v) => {
    $(id).addEventListener('pointerdown', pushHistory);
    $(id).addEventListener('input', e => {
      $(valId).textContent = formatFn(e.target.value);
      updateTextLive(t => t[field] = scaleFn(Number(e.target.value)), false);
    });
    $(id).addEventListener('change', scheduleThumbs);
  };
  bindTextSlider('lineHeight', 'lineHeight', 'lineHeightVal', v => Number(v).toFixed(2));
  bindTextSlider('letterSpacing', 'letterSpacing', 'letterSpacingVal', v => v);
  bindTextSlider('textRotation', 'rotation', 'textRotationVal', v => v + '°');
  bindTextSlider('textOpacity', 'opacity', 'textOpacityVal', v => v + '%', v => v / 100);

  $('textOnlyCurrentBtn').addEventListener('click', () => {
    const t = getSelectedText(); if (!t) return;
    pushHistory();
    t.startFrame = state.viewIndex; t.endFrame = state.viewIndex;
    syncTextInspector(); renderPreview(); scheduleThumbs();
  });
  $('textAllFramesBtn').addEventListener('click', () => {
    const t = getSelectedText(); if (!t) return;
    pushHistory();
    t.startFrame = 0; t.endFrame = state.frames.length - 1;
    syncTextInspector(); renderPreview(); scheduleThumbs();
  });
  $('textStartFrame').addEventListener('change', () => setFrameCensorRange('text'));
  $('textEndFrame').addEventListener('change', () => setFrameCensorRange('text'));
  $('duplicateTextBtn').addEventListener('click', () => {
    const t = getSelectedText(); if (!t) return;
    pushHistory();
    const copy = { ...cloneJSON(t), id: uid(), x: clamp(t.x + 4, 0, 100), y: clamp(t.y + 6, 0, 100) };
    state.texts.push(copy);
    state.selectedTextId = copy.id;
    syncTextInspector(); renderPreview(); scheduleThumbs();
  });
  $('deleteTextBtn').addEventListener('click', () => {
    const t = getSelectedText(); if (!t) return;
    pushHistory();
    state.texts = state.texts.filter(x => x.id !== t.id);
    state.selectedTextId = state.texts[state.texts.length - 1]?.id || null;
    syncTextInspector(); renderPreview(); scheduleThumbs();
  });

  // Filters
  document.querySelectorAll('[data-filter]').forEach(b => b.addEventListener('click', () => {
    pushHistory();
    state.adjust = { ...FILTER_PRESETS[b.dataset.filter], preset: b.dataset.filter };
    syncAllControls(); renderPreview(); scheduleThumbs();
  }));
  const bindAdjust = (id, key, suffix = '%') => {
    $(id).addEventListener('pointerdown', pushHistory);
    $(id).addEventListener('input', e => {
      const v = Number(e.target.value);
      state.adjust[key] = v;
      state.adjust.preset = 'custom';
      $(id + 'Val').textContent = v + suffix;
      document.querySelectorAll('[data-filter]').forEach(b => b.classList.remove('active'));
      renderPreview();
    });
    $(id).addEventListener('change', scheduleThumbs);
  };
  bindAdjust('brightness', 'brightness');
  bindAdjust('contrast', 'contrast');
  bindAdjust('saturate', 'saturate');
  bindAdjust('hue', 'hue', '°');
  bindAdjust('blur', 'blur', '');
  $('resetFiltersBtn').addEventListener('click', () => {
    pushHistory();
    state.adjust = { ...DEFAULT_ADJUST };
    syncAllControls(); renderPreview(); scheduleThumbs();
  });

  // Crop & geometry
  $('startCropBtn').addEventListener('click', startCrop);
  $('applyCropBtn').addEventListener('click', applyCrop);
  $('cancelCropBtn').addEventListener('click', cancelCrop);
  $('resetCropBtn').addEventListener('click', resetCrop);
  document.querySelectorAll('[data-crop-ratio]').forEach(b => b.addEventListener('click', () => setCropRatio(b.dataset.cropRatio)));
  $('rotateBtn').addEventListener('click', () => transformBaseCanvases('rotate'));
  $('flipHBtn').addEventListener('click', () => transformBaseCanvases('flipH'));

  // Censor
  $('addCensorBtn').addEventListener('click', addCensorBox);
  document.querySelectorAll('[data-censor-mode]').forEach(b => b.addEventListener('click', () => {
    const c = getSelectedCensor();
    if (!c) { addCensorBox(); }
    const target = getSelectedCensor();
    pushHistory();
    target.mode = b.dataset.censorMode;
    syncCensorControls(); renderPreview(); scheduleThumbs();
  }));
  $('censorStrength').addEventListener('pointerdown', pushHistory);
  $('censorStrength').addEventListener('input', e => {
    const c = getSelectedCensor(); if (!c) return;
    c.strength = Number(e.target.value);
    $('censorStrengthVal').textContent = toPersianDigits(c.strength);
    renderPreview();
  });
  $('censorStrength').addEventListener('change', scheduleThumbs);
  $('censorStartFrame').addEventListener('change', () => setFrameCensorRange('censor'));
  $('censorEndFrame').addEventListener('change', () => setFrameCensorRange('censor'));
  $('censorAllFramesBtn').addEventListener('click', () => {
    const c = getSelectedCensor(); if (!c) return;
    pushHistory();
    c.startFrame = 0; c.endFrame = state.frames.length - 1;
    syncCensorControls(); renderPreview(); scheduleThumbs();
  });
  $('deleteCensorBtn').addEventListener('click', () => {
    const c = getSelectedCensor(); if (!c) { toast('ناحیه‌ای انتخاب نشده است.'); return; }
    pushHistory();
    state.censors = state.censors.filter(x => x.id !== c.id);
    state.selectedCensorId = null;
    syncCensorControls(); renderPreview(); scheduleThumbs();
  });

  // Frames panel
  $('fpsInput').addEventListener('change', e => {
    pushHistory();
    state.fps = clamp(Math.round(Number(e.target.value) || state.baseFps), 1, 50);
    e.target.value = state.fps;
    syncAllControls();
  });
  document.querySelectorAll('[data-speed]').forEach(b => b.addEventListener('click', () => {
    pushHistory();
    state.fps = clamp(Math.round(state.baseFps * Number(b.dataset.speed)), 1, 50);
    syncAllControls();
  }));
  $('dupFrameBtn').addEventListener('click', duplicateCurrentFrame);
  $('delFrameBtn').addEventListener('click', deleteCurrentFrame);
  $('moveFrameBtn').addEventListener('click', moveCurrentFrameForward);
  $('reverseFramesBtn').addEventListener('click', reverseAllFrames);
  $('boomerangBtn').addEventListener('click', boomerangFrames);
  $('applyTrimBtn').addEventListener('click', trimFramesToRange);

  const setBrush = on => {
    state.brushOn = on;
    if (on) { state.cropMode = false; $('cropActionBar').hidden = true; state.playing = false; }
    $('brushToggleBtn').classList.toggle('active', on);
    $('brushToggleBtn').setAttribute('aria-pressed', String(on));
    $('stopBrushBtn').hidden = !on;
    $('overlay').style.cursor = on ? 'crosshair' : 'default';
  };
  $('brushToggleBtn').addEventListener('click', () => setBrush(!state.brushOn));
  $('stopBrushBtn').addEventListener('click', () => setBrush(false));
  $('brushSize').addEventListener('input', e => $('brushSizeVal').textContent = e.target.value);
  $('undoStrokeBtn').addEventListener('click', () => {
    const f = state.frames[state.viewIndex];
    if (!f || !f.strokes.length) { toast('ترسیمی روی این فریم ثبت نشده است.'); return; }
    pushHistory();
    state.frames[state.viewIndex] = { ...f, strokes: f.strokes.slice(0, -1) };
    renderPreview(); scheduleThumbs();
  });
  $('clearFrameDrawingBtn').addEventListener('click', () => {
    const f = state.frames[state.viewIndex];
    if (!f || !f.strokes.length) { toast('ترسیمی روی این فریم ثبت نشده است.'); return; }
    pushHistory();
    state.frames[state.viewIndex] = { ...f, strokes: [] };
    renderPreview(); scheduleThumbs();
  });

  // Transport & overlay
  $('playBtn').addEventListener('click', () => { state.playing = !state.playing; frameAccumulator = 0; syncTransportUI(); });
  $('prevFrameBtn').addEventListener('click', () => { state.playing = false; state.viewIndex = (state.viewIndex - 1 + state.frames.length) % state.frames.length; renderPreview(); });
  $('nextFrameBtn').addEventListener('click', () => { state.playing = false; state.viewIndex = (state.viewIndex + 1) % state.frames.length; renderPreview(); });
  $('positionSlider').addEventListener('input', e => { state.playing = false; state.viewIndex = Number(e.target.value); renderPreview(); });
  const ov = $('overlay');
  ov.addEventListener('pointerdown', onOverlayPointerDown);
  ov.addEventListener('pointermove', onOverlayPointerMove);
  ov.addEventListener('pointerup', onOverlayPointerUp);
  ov.addEventListener('pointercancel', onOverlayPointerUp);
  ov.addEventListener('dblclick', e => {
    if (state.cropMode || state.brushOn) return;
    const pt = clientToOverlay(e);
    addTextLayer({
      text: '',
      x: clamp(pt.x / $('overlay').width * 100, 5, 95),
      y: clamp(pt.y / $('overlay').height * 100, 5, 95),
      focus: true
    });
  });

  // Timeline selection
  $('selectAllFramesBtn').addEventListener('click', () => { state.checkedFrames = new Set(state.frames.map((_, i) => i)); renderThumbnails(); });
  $('clearFrameSelectionBtn').addEventListener('click', () => { state.checkedFrames.clear(); renderThumbnails(); });

  // Export controls
  document.querySelectorAll('[data-format]').forEach(b => b.addEventListener('click', () => {
    state.exportFormat = b.dataset.format;
    document.querySelectorAll('[data-format]').forEach(x => x.classList.toggle('active', x === b));
    $('formatHint').textContent = FORMAT_HINTS[state.exportFormat];
    $('ultraBox').hidden = state.exportFormat !== 'gif';
    updateExportButtonLabel();
  }));
  document.querySelectorAll('[data-target-mb]').forEach(b => b.addEventListener('click', () => {
    $('targetSizeUnit').value = 'MB';
    $('targetSizeMB').value = b.dataset.targetMb;
    syncTargetControls();
  }));
  $('targetSizeMB').addEventListener('input', syncTargetControls);
  $('targetSizeMB').addEventListener('change', () => { $('targetSizeMB').value = Number(getTargetMB() * ($('targetSizeUnit').value === 'KB' ? 1024 : 1)).toFixed(2).replace(/\.00$/, ''); syncTargetControls(); });
  $('targetSizeUnit').addEventListener('change', syncTargetControls);
  document.querySelectorAll('[data-quality]').forEach(b => b.addEventListener('click', () => {
    state.quality = b.dataset.quality;
    document.querySelectorAll('[data-quality]').forEach(x => x.classList.toggle('active', x === b));
  }));
  $('exportBtn').addEventListener('click', () => runExport());
  $('quickMp4Btn').addEventListener('click', () => runExport('mp4'));
  $('cancelExportBtn').addEventListener('click', () => { if (exportAbort) exportAbort.abort(); });
  $('shareResultBtn').addEventListener('click', shareLastResult);
  $('copyResultBtn').addEventListener('click', copyExportToClipboard);
  $('copyStillBtn').addEventListener('click', copyCurrentFrameToClipboard);
  $('downloadStillBtn').addEventListener('click', downloadCurrentStill);
  $('extractSelectedBtn').addEventListener('click', () => extractFramesZip('selected'));
  $('extractAllBtn').addEventListener('click', () => extractFramesZip('all'));

  window.addEventListener('resize', () => { fitStageToViewport(); renderPreview(); });
  document.addEventListener('keydown', e => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (!state.loaded) return;
    if (e.code === 'Space') { e.preventDefault(); state.playing = !state.playing; syncTransportUI(); }
    else if (e.key === 'ArrowRight') { state.playing = false; state.viewIndex = (state.viewIndex + 1) % state.frames.length; renderPreview(); }
    else if (e.key === 'ArrowLeft') { state.playing = false; state.viewIndex = (state.viewIndex - 1 + state.frames.length) % state.frames.length; renderPreview(); }
  });
}

async function init() {
  populateFontSelect();
  bindEvents();
  updateExportButtonLabel();
  if (isStaticHost()) {
    $('staticModeBox').hidden = false;
    try { $('customBackendUrl').value = localStorage.getItem('giflab_backend_url') || ''; } catch {}
  }
  refreshHistoryUI();
  fitStageToViewport();
  requestAnimationFrame(tick);
  if (document.fonts && document.fonts.addEventListener) {
    document.fonts.addEventListener('loadingdone', () => { if (state.loaded) { renderPreview(); scheduleThumbs(); } });
  }
  preloadFonts();
  // If preview opened via non-localhost proxy, API still works relative to origin.
  void 0;
}

init();
