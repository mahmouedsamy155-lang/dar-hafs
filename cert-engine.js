/*!
 * cert-engine.js — محرك رسم الشهادات (نسخة مستقلة)
 * Standalone certificate rendering engine, extracted from the Dar Hafs app spec (§3).
 *
 * ES module. No dependencies, no build step, works straight from a <script type="module">.
 *
 *   import {
 *     render, toPNG, toJPG, toPDF, toZIP, print,
 *     DEFAULT_DESIGN, createDefaultDesign, designWarnings,
 *     FONTS, PAGE_SIZES, ready, setDefaultLogo
 *   } from './cert-engine.js';
 *
 *   await render(canvas, design, data);          // draws on screen at devicePixelRatio
 *   const png  = await toPNG(design, data);      // Blob image/png   (scale 3 by default)
 *   const jpg  = await toJPG(design, data);      // Blob image/jpeg
 *   const pdf  = await toPDF([{design, data}]);  // Blob application/pdf (one page per item)
 *   const zip  = await toZIP([{design, data}]);  // Blob application/zip (one PNG per item)
 *   print(design, data);                         // opens a RTL print window
 *
 * Design model (§3.4). Coordinates are percentages of the design box:
 *   { width, height, orientation, pageSize, bg, bgImage,
 *     frame: { show, color, width, inset },
 *     decor: { show, color },
 *     elements: [{ id, type, field, text, x, y, w, h, rot, z, hidden, locked,
 *                  src, font, size, color, gradient, align, lineHeight, letterSpacing,
 *                  bold, italic }] }
 *
 * Data model (§3.1), all optional strings:
 *   { name, title, achievement, reason/body, date, number, org, teacher, supervisor,
 *     gender: 'm'|'f', logo }
 *
 * Every function that draws returns a Promise: images and webfonts have to be ready
 * before a canvas can be trusted. `render` resolves with the canvas it drew on.
 */

/* ─────────────────────────────── constants ─────────────────────────────── */

/** The four font stacks from §3.5, verbatim. */
export const FONTS = Object.freeze({
  naskh:   "'Noto Naskh Arabic', 'Amiri', serif",
  cairo:   "'Cairo', system-ui, sans-serif",
  classic: "Georgia, 'Times New Roman', serif",
  modern:  "system-ui, sans-serif",
});

/** Page sizes in CSS px at 96dpi (§3.5). Portrait swaps the two numbers. */
export const PAGE_SIZES = Object.freeze({
  A4: Object.freeze({ width: 1123, height: 794 }),
  A5: Object.freeze({ width: 794, height: 559 }),
});

/** Per-element defaults from §3.4. */
export const ELEMENT_DEFAULTS = Object.freeze({
  rot: 0,
  z: 1,
  font: FONTS.naskh,
  size: 28,
  color: '#2B2A26',
  align: 'center',
  lineHeight: 1.7,
  letterSpacing: 0,
});

/** Identity defaults (§2.1): primary green, gold, org name. */
export const IDENTITY_DEFAULTS = Object.freeze({
  primary: '#3F6B3F',
  gold: '#C9A227',
  org: 'دار حفص',
});

/** The eight swatches offered by the text colour picker (§3.3). */
export const SWATCHES = Object.freeze([
  '#2B2A26', '#3F6B3F', '#C9A227', '#8B1E1E',
  '#1E3A8A', '#0F766E', '#7C3AED', '#FFFFFF',
]);

/** The default body text, verbatim from §3.4. */
export const DEFAULT_BODY =
  'تتقدم [الجهة] بخالص الشكر والتقدير إلى [الطالب] تقديرًا لاجتهاده ومثابرته وتميزه، ' +
  'وتحقيقه [الإنجاز]، سائلين الله له دوام التوفيق والنجاح.';

/** Placeholders understood inside any text field (§3.5). */
export const PLACEHOLDERS = Object.freeze({
  '[الجهة]': 'org',
  '[الطالب]': 'name',
  '[الإنجاز]': 'achievement',
  '[التاريخ]': 'date',
  '[الرقم]': 'number',
});

/** Feminine rewrites, verbatim from §3.5. Order matters: longest first. */
export const FEMININE = Object.freeze([
  ['لاجتهاده', 'لاجتهادها'],
  ['ومثابرته', 'ومثابرتها'],
  ['وتميزه', 'وتميزها'],
  ['وتحقيقه', 'وتحقيقها'],
  ['له دوام', 'لها دوام'],
]);

/** Text fields the engine understands; anything else behaves like `custom` (§3.5). */
export const TEXT_FIELDS = Object.freeze([
  'title', 'name', 'achievement', 'date', 'number', 'org', 'teacher', 'supervisor', 'body', 'custom',
]);

/* ─────────────────────────────── utilities ─────────────────────────────── */

const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';

export function clone(value) {
  if (value == null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(clone);
  const out = {};
  for (const k of Object.keys(value)) out[k] = clone(value[k]);
  return out;
}

const num = (v, fallback) => (Number.isFinite(+v) ? +v : fallback);

let uidCounter = 0;
export function uid(prefix = 'el') {
  uidCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${uidCounter.toString(36)}`;
}

/** Strip characters no filesystem likes, collapse spaces, cap the length (§3.6 ZIP rule). */
export function sanitizeFilename(name, fallback = 'certificate') {
  const cleaned = String(name == null ? '' : name)
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned || fallback;
}

/** `اسم الطالب-الرقم` → else `اسم الطالب-التاريخ` → else `certificate` (§3.6). */
export function fileBaseName(data = {}) {
  const name = (data.name || '').trim();
  const tail = (data.number || '').trim() || (data.date || '').trim();
  if (name && tail) return sanitizeFilename(`${name}-${tail}`);
  if (name) return sanitizeFilename(name);
  return 'certificate';
}

/** RTL if the string carries Arabic letters, otherwise LTR. */
export function textDirection(text) {
  return /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(String(text || '')) ? 'rtl' : 'ltr';
}

/** YYYY-MM-DD → «7 سبتمبر 2026» in ar-EG. Anything else passes through untouched. */
export function formatDate(value) {
  const s = String(value == null ? '' : value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const [y, m, d] = s.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(date.getTime())) return s;
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
    }).format(date);
  } catch {
    return s;
  }
}

/* ────────────────────────── the default design ────────────────────────── */

let defaultLogo = null;

/**
 * The app's embedded logo, supplied once by the host app (§3.4: logo falls back
 * to the app logo when the organisation has none). Pass a data URL.
 */
export function setDefaultLogo(dataUrl) {
  defaultLogo = dataUrl || null;
}

export function getDefaultLogo() {
  return defaultLogo;
}

/**
 * The nine default elements of §3.4, in drawing order.
 * x/y/w/h are percentages; font sizes are CSS px on the 1123px-wide canvas.
 */
function defaultElements(primary, gold) {
  const base = { ...ELEMENT_DEFAULTS, rot: 0, hidden: false, locked: false, bold: false, italic: false, gradient: { on: false, color: gold } };
  return [
    { ...base, id: 'logo',      type: 'image', field: 'logo',  src: '',   x: 44, y: 5,  w: 12, h: 15, z: 1 },
    { ...base, id: 'org',       type: 'text',  field: 'org',   text: '',   x: 20, y: 21, w: 60, h: 7,  z: 2, size: 26, bold: true,  color: gold },
    { ...base, id: 'title',     type: 'text',  field: 'title', text: '',   x: 15, y: 29, w: 70, h: 9,  z: 3, size: 46, bold: true,  color: primary },
    { ...base, id: 'intro',     type: 'text',  field: 'custom', text: 'تمنح هذه الشهادة إلى', x: 25, y: 40, w: 50, h: 6, z: 4, size: 20 },
    { ...base, id: 'name',      type: 'text',  field: 'name',  text: '',   x: 15, y: 46, w: 70, h: 9,  z: 5, size: 40, bold: true,  color: primary },
    { ...base, id: 'body',      type: 'text',  field: 'body',  text: DEFAULT_BODY, x: 12, y: 56, w: 76, h: 16, z: 6, size: 20 },
    { ...base, id: 'number',    type: 'text',  field: 'number', text: '',  x: 6,  y: 86, w: 24, h: 6,  z: 7, size: 16, align: 'right', color: '#6b6b60' },
    { ...base, id: 'date',      type: 'text',  field: 'date',  text: '',   x: 70, y: 86, w: 24, h: 6,  z: 8, size: 16, align: 'left',  color: '#6b6b60' },
    { ...base, id: 'teacher',   type: 'text',  field: 'teacher', text: '', x: 34, y: 86, w: 32, h: 6,  z: 9, size: 16, color: '#6b6b60' },
  ];
}

/**
 * A fresh default design. Pass identity values to restyle it the way
 * «إعادة التصميم الافتراضي» does in §3.3.
 *
 *   createDefaultDesign({ primary: '#3F6B3F', gold: '#C9A227', org: 'دار حفص',
 *                         pageSize: 'A4', orientation: 'landscape', logo })
 */
export function createDefaultDesign(opts = {}) {
  const primary = opts.primary || IDENTITY_DEFAULTS.primary;
  const gold = opts.gold || IDENTITY_DEFAULTS.gold;
  const org = opts.org != null ? opts.org : IDENTITY_DEFAULTS.org;
  const pageSize = PAGE_SIZES[opts.pageSize] ? opts.pageSize : 'A4';
  const orientation = opts.orientation === 'portrait' ? 'portrait' : 'landscape';
  const size = PAGE_SIZES[pageSize];
  const width = orientation === 'portrait' ? size.height : size.width;
  const height = orientation === 'portrait' ? size.width : size.height;

  const elements = defaultElements(primary, gold);
  const orgEl = elements.find((e) => e.id === 'org');
  if (orgEl) orgEl.text = org;

  return {
    width,
    height,
    orientation,
    pageSize,
    bg: opts.bg || '#FFFDF6',
    bgImage: null,
    frame: { show: true, color: gold, width: 6, inset: 22 },
    decor: { show: true, color: gold },
    elements,
    logo: opts.logo || null,
  };
}

/** A frozen snapshot of the default design, for reference and for cloning. */
export const DEFAULT_DESIGN = Object.freeze(createDefaultDesign());

/**
 * «إضافة قالب شهادة» من صورة (§3.8): width fixed at 1123px, height by the image
 * ratio, orientation from the ratio, pageSize 'custom', the image becomes the
 * background, frame and decor off, image elements dropped and text elements kept.
 */
export async function designFromImage(src, opts = {}) {
  const img = await loadImage(src);
  const width = opts.width || 1123;
  const naturalWidth = img ? (img.naturalWidth || img.width) : (opts.naturalWidth || width);
  const naturalHeight = img ? (img.naturalHeight || img.height) : (opts.naturalHeight || width);
  const height = Math.max(1, Math.round(width * (naturalHeight / Math.max(1, naturalWidth))));
  const design = createDefaultDesign(opts);
  design.width = width;
  design.height = height;
  design.orientation = naturalWidth >= naturalHeight ? 'landscape' : 'portrait';
  design.pageSize = 'custom';
  design.bg = opts.bg || '#FFFFFF';
  design.bgImage = src;
  design.frame = { ...design.frame, show: false };
  design.decor = { ...design.decor, show: false };
  design.elements = design.elements.filter((el) => el.type === 'text');
  return design;
}

/* ─────────────────────── normalising the design model ─────────────────────── */


/** Fill every missing field so drawing code never has to guess. Never mutates. */
export function normalizeDesign(input) {
  const src = clone(input || {});
  const pageSize = PAGE_SIZES[src.pageSize] ? src.pageSize : null;
  let width = num(src.width, 0);
  let height = num(src.height, 0);
  if ((!width || !height) && pageSize) {
    const size = PAGE_SIZES[pageSize];
    const portrait = src.orientation === 'portrait';
    width = portrait ? size.height : size.width;
    height = portrait ? size.width : size.height;
  }
  width = width || PAGE_SIZES.A4.width;
  height = height || PAGE_SIZES.A4.height;

  const orientation = src.orientation === 'portrait' || (src.orientation == null && height > width)
    ? 'portrait' : 'landscape';

  const frame = { show: true, color: IDENTITY_DEFAULTS.gold, width: 6, inset: 22, ...(src.frame || {}) };
  const decor = { show: true, color: IDENTITY_DEFAULTS.gold, ...(src.decor || {}) };

  const elements = (Array.isArray(src.elements) ? src.elements : []).map((raw, i) => {
    const el = { ...ELEMENT_DEFAULTS, ...raw };
    el.id = el.id || uid('el');
    el.type = el.type === 'image' ? 'image' : 'text';
    el.field = el.field || (el.type === 'image' ? 'logo' : 'custom');
    el.text = el.text == null ? '' : String(el.text);
    el.x = num(el.x, 10);
    el.y = num(el.y, 10);
    el.w = num(el.w, 30);
    el.h = num(el.h, 8);
    el.rot = num(el.rot, 0);
    el.z = num(el.z, i + 1);
    el.size = Math.max(1, num(el.size, ELEMENT_DEFAULTS.size));
    el.lineHeight = Math.max(0.5, num(el.lineHeight, ELEMENT_DEFAULTS.lineHeight));
    el.letterSpacing = num(el.letterSpacing, 0);
    el.align = el.align === 'left' || el.align === 'right' ? el.align : 'center';
    el.font = el.font || ELEMENT_DEFAULTS.font;
    el.color = el.color || ELEMENT_DEFAULTS.color;
    el.gradient = el.gradient && el.gradient.on
      ? { on: true, color: el.gradient.color || IDENTITY_DEFAULTS.gold }
      : { on: false, color: el.gradient?.color || IDENTITY_DEFAULTS.gold };
    el.bold = !!el.bold;
    el.italic = !!el.italic;
    el.hidden = !!el.hidden;
    el.locked = !!el.locked;
    el.src = el.src || '';
    return el;
  });

  return {
    ...src,
    width,
    height,
    orientation,
    pageSize: pageSize || src.pageSize || 'custom',
    bg: src.bg || '#FFFDF6',
    bgImage: src.bgImage || null,
    frame,
    decor,
    elements,
    logo: src.logo || null,
  };
}

/* ───────────────────────── text: values, wrapping ───────────────────────── */

/** Feminine rewrites (§3.5), applied to any text that ends up on the sheet. */
export function feminize(text) {
  let out = String(text == null ? '' : text);
  for (const [from, to] of FEMININE) out = out.split(from).join(to);
  return out;
}

/** `[الجهة]` → org, `[الطالب]` → name, … Empty values become empty strings (§3.5). */
export function substitute(text, data = {}) {
  let out = String(text == null ? '' : text);
  for (const [token, key] of Object.entries(PLACEHOLDERS)) {
    const value = data[key];
    out = out.split(token).join(value == null ? '' : String(value));
  }
  return out;
}

/** The string an element actually prints, after field lookup, substitution and gender. */
export function elementText(el, data = {}) {
  const d = data || {};
  let value;
  switch (el.field) {
    case 'title':       value = d.title != null && d.title !== '' ? d.title : (el.text || 'شهادة تقدير'); break;
    case 'name':        value = d.name; break;
    case 'org':         value = d.org != null && d.org !== '' ? d.org : (el.text || IDENTITY_DEFAULTS.org); break;
    case 'date':        value = formatDate(d.date); break;
    case 'number':      value = d.number; break;
    case 'teacher':     value = d.teacher; break;
    case 'supervisor':  value = d.supervisor; break;
    case 'achievement': value = d.achievement; break;
    case 'body':        value = d.body != null && d.body !== '' ? d.body : (d.reason != null && d.reason !== '' ? d.reason : el.text || DEFAULT_BODY); break;
    default:            value = el.text; break;
  }
  let text = substitute(value, { ...d, date: formatDate(d.date), org: d.org != null && d.org !== '' ? d.org : IDENTITY_DEFAULTS.org });
  if (d.feminine || d.gender === 'f') text = feminize(text);
  return text;
}

const spacingSupported = (() => {
  if (!isBrowser) return false;
  try {
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.letterSpacing = '2px';
    return ctx.letterSpacing === '2px';
  } catch { return false; }
})();

function applySpacing(ctx, ls) {
  if (spacingSupported) ctx.letterSpacing = ls ? `${ls}px` : '0px';
}

function measure(ctx, text, ls) {
  const width = ctx.measureText(text).width;
  if (!ls || spacingSupported) return width;
  const count = Array.from(text).length;
  return width + Math.max(0, count - 1) * ls;
}

/**
 * Greedy word wrap. Explicit \n always breaks. Words longer than the box are
 * broken by character so nothing runs off the sheet.
 * Returns an array of line strings.
 */
export function wrapLines(ctx, text, maxWidth, ls = 0, font = '') {
  const lines = [];
  const paragraphs = String(text == null ? '' : text).split(/\r?\n/);
  if (font) ctx.font = font;
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter((w) => w.length > 0);
    if (!words.length) { lines.push(''); continue; }
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measure(ctx, candidate, ls) <= maxWidth || !current) {
        if (!current && measure(ctx, word, ls) > maxWidth) {
          // single word wider than the box: break it by grapheme
          let chunk = '';
          for (const ch of Array.from(word)) {
            if (chunk && measure(ctx, chunk + ch, ls) > maxWidth) { lines.push(chunk); chunk = ch; }
            else chunk += ch;
          }
          current = chunk;
        } else {
          current = candidate;
        }
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

/* ───────────────────────────── images & fonts ───────────────────────────── */

const imageCache = new Map();

/** Load (and cache) an image. Resolves with null instead of rejecting on failure. */
export function loadImage(src) {
  const key = String(src || '');
  if (!key) return Promise.resolve(null);
  if (imageCache.has(key)) return imageCache.get(key);
  const promise = new Promise((resolve) => {
    if (!isBrowser) { resolve(null); return; }
    const img = new Image();
    if (/^https?:/i.test(key)) img.crossOrigin = 'anonymous'; // §3.5
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.decoding = 'async';
    img.src = key;
  });
  imageCache.set(key, promise);
  return promise;
}

/** Drop a cached image (after the user replaces a logo, say). */
export function forgetImage(src) {
  imageCache.delete(String(src || ''));
}

function familiesOf(stack) {
  return String(stack || '')
    .split(',')
    .map((part) => part.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean)
    .map((family) => (/^[a-zA-Z0-9 _-]+$/.test(family) ? `'${family}'` : family));
}

let fontsPromise = null;

/**
 * Make sure the webfonts named in FONTS are actually available to canvas.
 * Safe to call repeatedly; every render awaits it.
 */
export function ready() {
  if (!isBrowser) return Promise.resolve();
  if (fontsPromise) return fontsPromise;
  fontsPromise = (async () => {
    try {
      if (document.fonts && document.fonts.load) {
        const jobs = [];
        const stacks = new Set(Object.values(FONTS));
        for (const stack of stacks) {
          for (const family of familiesOf(stack)) {
            jobs.push(document.fonts.load(`400 28px ${family}`).catch(() => null));
            jobs.push(document.fonts.load(`700 28px ${family}`).catch(() => null));
          }
        }
        await Promise.all(jobs);
      }
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
    } catch { /* fonts are best effort: the stack falls back */ }
  })();
  return fontsPromise;
}

/* ───────────────────────────── drawing primitives ───────────────────────────── */

const px = (percent, total) => (percent / 100) * total;

/** The reference canvas width that `size` is measured against (§3.5). */
export const TYPE_REFERENCE_WIDTH = 1123;

/** Type size in canvas px. `size` is a ratio of the design width, so the same
 *  number keeps the same proportion on A4, A5 or a custom sheet. */
export function typeSize(el, design) {
  return Math.max(1, num(el.size, 28) * (design.width / TYPE_REFERENCE_WIDTH));
}

function fontString(el, size) {
  const style = el.italic ? 'italic ' : '';
  const weight = el.bold ? '700' : '400';
  return `${style}${weight} ${size}px ${el.font}`;
}

function fillStyleFor(ctx, el, boxX, boxW) {
  if (el.gradient && el.gradient.on) {
    const grad = ctx.createLinearGradient(boxX, 0, boxX + boxW, 0); // §3.5: horizontal
    grad.addColorStop(0, el.color);
    grad.addColorStop(1, el.gradient.color);
    return grad;
  }
  return el.color;
}

function drawBackground(ctx, d) {
  const { width: W, height: H } = d;
  ctx.fillStyle = d.bg || '#FFFDF6';
  ctx.fillRect(0, 0, W, H);
  const img = d.bgImage && imageCacheResolved.get(d.bgImage);
  if (img) {
    // cover
    const ratio = Math.max(W / img.width, H / img.height);
    const w = img.width * ratio;
    const h = img.height * ratio;
    ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
  }
}

/** Two rectangles: the frame stroke at `inset`, then a 1px hairline at `inset + 10` (§3.5). */
function drawFrame(ctx, d) {
  const { frame, width: W, height: H } = d;
  if (!frame || !frame.show) return;
  const inset = num(frame.inset, 22);
  const weight = Math.max(0.5, num(frame.width, 6));
  ctx.save();
  ctx.strokeStyle = frame.color || IDENTITY_DEFAULTS.gold;
  ctx.lineWidth = weight;
  ctx.strokeRect(inset + weight / 2, inset + weight / 2, W - 2 * inset - weight, H - 2 * inset - weight);
  ctx.lineWidth = 1;
  ctx.strokeRect(inset + 10, inset + 10, W - 2 * (inset + 10), H - 2 * (inset + 10));
  ctx.restore();
}

/**
 * Four corner ornaments: one quarter arc per corner plus a 5px dot, 18px inside
 * the frame, 2px stroke (§3.5).
 */
function drawDecor(ctx, d) {
  const { decor, frame, width: W, height: H } = d;
  if (!decor || !decor.show) return;
  const off = num(frame?.inset, 22) + 18;
  const R = 22;
  const color = decor.color || IDENTITY_DEFAULTS.gold;
  const corners = [
    { x: off, y: off, a0: 0, a1: Math.PI / 2 },
    { x: W - off, y: off, a0: Math.PI / 2, a1: Math.PI },
    { x: W - off, y: H - off, a0: Math.PI, a1: (Math.PI * 3) / 2 },
    { x: off, y: H - off, a0: (Math.PI * 3) / 2, a1: Math.PI * 2 },
  ];
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (const c of corners) {
    ctx.beginPath();
    ctx.arc(c.x, c.y, R, c.a0, c.a1);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(c.x, c.y, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawTextElement(ctx, el, d, data, opts) {
  const text = elementText(el, data);
  if (!text.trim()) return;
  const W = d.width;
  const H = d.height;
  const boxX = px(el.x, W);
  const boxY = px(el.y, H);
  const boxW = px(el.w, W);
  const boxH = px(el.h, H);
  if (boxW <= 0 || boxH <= 0) return;

  const ls = num(el.letterSpacing, 0);

  let size = typeSize(el, d);
  let font = fontString(el, size);
  let lines = wrapLines(ctx, text, boxW, ls, font);
  let lh = size * el.lineHeight;
  let total = lines.length * lh;

  // Opt-in shrink-to-fit: never silently smaller unless the caller asks for it.
  if (opts.autoShrink) {
    let factor = 1;
    while (total > boxH && factor > 0.5) {
      factor -= 0.05;
      size = typeSize(el, d) * factor;
      font = fontString(el, size);
      lines = wrapLines(ctx, text, boxW, ls, font);
      lh = size * el.lineHeight;
      total = lines.length * lh;
    }
    ctx.font = font;
  }

  ctx.save();
  if (el.shadow && el.shadow.enabled) {
    ctx.shadowColor = el.shadow.color || 'rgba(0,0,0,.25)';
    ctx.shadowBlur = Math.max(0, num(el.shadow.blur, 6));
    ctx.shadowOffsetX = num(el.shadow.x, 2);
    ctx.shadowOffsetY = num(el.shadow.y, 2);
  }
  if (el.rot) {
    const cx = boxX + boxW / 2;
    const cy = boxY + boxH / 2;
    ctx.translate(cx, cy);
    ctx.rotate((el.rot * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }
  if (el.frame && el.frame.enabled) {
    ctx.save();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = el.frame.color || IDENTITY_DEFAULTS.gold;
    ctx.lineWidth = Math.max(0.5, num(el.frame.width, 2));
    ctx.strokeRect(boxX, boxY, boxW, boxH);
    ctx.restore();
  }
  if (opts.clipText) {
    ctx.beginPath();
    ctx.rect(boxX, boxY, boxW, boxH);
    ctx.clip();
  }

  ctx.font = font;
  ctx.direction = textDirection(text);
  ctx.textAlign = el.align;
  ctx.textBaseline = 'middle';
  applySpacing(ctx, ls);

  let startY = boxY + (boxH - total) / 2 + lh / 2;

  // Nudge the block up when the last line sits low (Arabic descenders need room).
  if (opts.baselineNudge !== false) startY -= size * 0.06;

  ctx.fillStyle = fillStyleFor(ctx, el, boxX, boxW);

  let x = boxX;
  if (el.align === 'center') x = boxX + boxW / 2;
  else if (el.align === 'right') x = boxX + boxW;

  const wordSpacingFallback = ls > 0 && !spacingSupported;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const y = startY + i * lh;
    if (wordSpacingFallback) drawLineWithWordSpacing(ctx, line, x, y, ls, el.align, boxW);
    else ctx.fillText(line, x, y);
  }
  ctx.restore();
}

/**
 * Fallback for browsers without ctx.letterSpacing: spacing between words only,
 * so Arabic cursive joining is never broken. (Chrome supports ctx.letterSpacing,
 * so this only runs on older engines.)
 */
function drawLineWithWordSpacing(ctx, line, x, y, ls, align, boxW) {
  const words = line.split(' ');
  const widths = words.map((w) => ctx.measureText(w).width);
  const total = widths.reduce((a, b) => a + b, 0) + ls * Math.max(0, words.length - 1);
  let cursor = x;
  if (align === 'center') cursor = x - total / 2;
  else if (align === 'right') cursor = x;
  const rtl = ctx.direction === 'rtl';
  if (rtl) {
    // lay words out right-to-left
    for (let i = 0; i < words.length; i += 1) {
      cursor -= widths[i];
      ctx.fillText(words[i], cursor, y);
      cursor -= ls;
    }
  } else {
    for (let i = 0; i < words.length; i += 1) {
      ctx.fillText(words[i], cursor, y);
      cursor += widths[i] + ls;
    }
  }
}

function drawImageElement(ctx, el, d, data) {
  const src = el.src || (el.field === 'logo' ? (data.logo || d.logo || defaultLogo) : '');
  const img = src ? imageCacheResolved.get(src) : null;
  if (!img) return;
  const W = d.width;
  const H = d.height;
  const boxX = px(el.x, W);
  const boxY = px(el.y, H);
  const boxW = px(el.w, W);
  const boxH = px(el.h, H);
  if (boxW <= 0 || boxH <= 0) return;

  const ratio = Math.min(boxW / img.width, boxH / img.height); // contain
  const w = img.width * ratio;
  const h = img.height * ratio;

  ctx.save();
  if (el.shadow && el.shadow.enabled) {
    ctx.shadowColor = el.shadow.color || 'rgba(0,0,0,.25)';
    ctx.shadowBlur = Math.max(0, num(el.shadow.blur, 6));
    ctx.shadowOffsetX = num(el.shadow.x, 2);
    ctx.shadowOffsetY = num(el.shadow.y, 2);
  }
  if (el.rot) {
    const cx = boxX + boxW / 2;
    const cy = boxY + boxH / 2;
    ctx.translate(cx, cy);
    ctx.rotate((el.rot * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }
  if (el.frame && el.frame.enabled) {
    ctx.save();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = el.frame.color || IDENTITY_DEFAULTS.gold;
    ctx.lineWidth = Math.max(0.5, num(el.frame.width, 2));
    ctx.strokeRect(boxX, boxY, boxW, boxH);
    ctx.restore();
  }
  ctx.drawImage(img, boxX + (boxW - w) / 2, boxY + (boxH - h) / 2, w, h);
  ctx.restore();
}

/** Resolved images for the current draw pass, keyed by src. */
const imageCacheResolved = new Map();

async function preloadImages(d, data) {
  const srcs = new Set();
  if (d.bgImage) srcs.add(d.bgImage);
  if (d.logo) srcs.add(d.logo);
  if (data && data.logo) srcs.add(data.logo);
  for (const el of d.elements) {
    if (el.type === 'image') {
      const src = el.src || (el.field === 'logo' ? (data?.logo || d.logo || defaultLogo) : '');
      if (src) srcs.add(src);
    }
  }
  const results = await Promise.all([...srcs].map(async (src) => [src, await loadImage(src)]));
  for (const [src, img] of results) {
    if (img) imageCacheResolved.set(src, img);
    else imageCacheResolved.delete(src);
  }
}

/* ─────────────────────────────── render ─────────────────────────────── */

async function drawDesign(ctx, d, data, opts) {
  const { width: W, height: H } = d;
  await preloadImages(d, data);
  ctx.save();
  ctx.setTransform(opts.scale, 0, 0, opts.scale, 0, 0);
  ctx.clearRect(0, 0, W, H);
  drawBackground(ctx, d);
  drawFrame(ctx, d);
  drawDecor(ctx, d);

  const ordered = d.elements
    .map((el, i) => ({ el, i }))
    .sort((a, b) => (a.el.z - b.el.z) || (a.i - b.i));

  for (const { el } of ordered) {
    if (el.hidden) continue;
    if (el.type === 'image') drawImageElement(ctx, el, d, data);
    else drawTextElement(ctx, el, d, data, opts);
  }
  ctx.restore();
}

/**
 * Draw a design onto a canvas. Backing store is design size × scale, so the
 * on-screen preview is sharp on a retina display (§2 requirement).
 * Resolves with the canvas.
 */
export async function render(canvas, design, data = {}, opts = {}) {
  const d = normalizeDesign(design);
  const scale = Math.max(0.1, num(opts.scale, isBrowser ? (window.devicePixelRatio || 1) : 1));
  await ready();
  canvas.width = Math.round(d.width * scale);
  canvas.height = Math.round(d.height * scale);
  if (opts.setCssSize !== false && canvas.style) {
    canvas.style.width = `${d.width}px`;
    canvas.style.height = `${d.height}px`;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context unavailable');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  await drawDesign(ctx, d, data, { ...opts, scale });
  return canvas;
}

/** Offscreen canvas, same drawing path. Used by every export. */
export async function renderToCanvas(design, data = {}, opts = {}) {
  if (!isBrowser) throw new Error('renderToCanvas needs a browser');
  const canvas = document.createElement('canvas');
  await render(canvas, design, data, { ...opts, setCssSize: false });
  return canvas;
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    if (canvas.toBlob) {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('toBlob returned null'))), type, quality);
    } else {
      try {
        const url = canvas.toDataURL(type, quality);
        const [head, body] = url.split(',');
        const mime = head.match(/:(.*?);/)[1];
        const bin = atob(body);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
        resolve(new Blob([bytes], { type: mime }));
      } catch (err) { reject(err); }
    }
  });
}

/* ─────────────────────────────── exports ─────────────────────────────── */

/** PNG at scale 3 by default (§3.5 export ratio). Resolves with a Blob. */
export async function toPNG(design, data = {}, opts = {}) {
  const canvas = await renderToCanvas(design, data, { ...opts, scale: num(opts.scale, 3) });
  return canvasToBlob(canvas, 'image/png');
}

/** JPEG at quality 0.95 by default (§3.6). */
export async function toJPG(design, data = {}, opts = {}) {
  const canvas = await renderToCanvas(design, data, { ...opts, scale: num(opts.scale, 3) });
  return canvasToBlob(canvas, 'image/jpeg', num(opts.quality, 0.95));
}

/** data: URL, handy for <img> previews (§3.6 preview uses 0.92 at ratio 2). */
export async function toDataURL(design, data = {}, opts = {}) {
  const canvas = await renderToCanvas(design, data, { ...opts, scale: num(opts.scale, 2) });
  return canvas.toDataURL(opts.type || 'image/jpeg', num(opts.quality, 0.92));
}

function latin1Bytes(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i += 1) out[i] = str.charCodeAt(i) & 0xff;
  return out;
}

function pdfNumber(value) {
  const rounded = Math.round(value * 1000) / 1000;
  return String(rounded);
}

function pdfHexString(str) {
  let hex = 'FEFF';
  for (const ch of String(str)) {
    const cp = ch.codePointAt(0);
    if (cp > 0xffff) {
      const v = cp - 0x10000;
      hex += (0xd800 + (v >> 10)).toString(16).toUpperCase().padStart(4, '0');
      hex += (0xdc00 + (v & 0x3ff)).toString(16).toUpperCase().padStart(4, '0');
    } else {
      hex += cp.toString(16).toUpperCase().padStart(4, '0');
    }
  }
  return `<${hex}>`;
}

/**
 * Hand-built PDF 1.4: one page per sheet, the JPEG embedded as DCTDecode,
 * page box = design size × 0.75pt (§3.6). No library involved.
 */
function buildPDF(pages, meta = {}) {
  const chunks = [];
  let length = 0;
  const offsets = {};
  const push = (u8) => { chunks.push(u8); length += u8.length; };
  const text = (s) => push(latin1Bytes(s));

  text('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // binary marker comment

  const count = pages.length;
  const infoNum = 3 + count * 3;

  const begin = (n) => { offsets[n] = length; text(`${n} 0 obj\n`); };
  const end = () => text('endobj\n');

  begin(1);
  text('<< /Type /Catalog /Pages 2 0 R >>\n');
  end();

  begin(2);
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  text(`<< /Type /Pages /Count ${count} /Kids [${kids}] >>\n`);
  end();

  pages.forEach((page, i) => {
    const pageNum = 3 + i * 3;
    const contentNum = pageNum + 1;
    const imageNum = pageNum + 2;
    const pw = pdfNumber(page.ptWidth);
    const ph = pdfNumber(page.ptHeight);

    begin(pageNum);
    text(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] `
      + `/Resources << /XObject << /Im0 ${imageNum} 0 R >> /ProcSet [/PDF /ImageC] >> `
      + `/Contents ${contentNum} 0 R >>\n`);
    end();

    const content = `q\n${pw} 0 0 ${ph} 0 0 cm\n/Im0 Do\nQ\n`;
    begin(contentNum);
    text(`<< /Length ${content.length} >>\nstream\n${content}endstream\n`);
    end();

    begin(imageNum);
    text(`<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} `
      + `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`);
    push(page.jpeg);
    text('\nendstream\n');
    end();
  });

  begin(infoNum);
  const title = meta.title ? ` /Title ${pdfHexString(meta.title)}` : '';
  text(`<< /Producer (cert-engine.js) /Creator (cert-engine.js)${title} >>\n`);
  end();

  const xrefOffset = length;
  const total = infoNum + 1;
  let xref = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let n = 1; n < total; n += 1) {
    xref += `${String(offsets[n] || 0).padStart(10, '0')} 00000 n \n`;
  }
  text(xref);
  text(`trailer\n<< /Size ${total} /Root 1 0 R /Info ${infoNum} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  return new Blob(chunks, { type: 'application/pdf' });
}

/** Accept a design, an array of designs, or an array of {design, data, filename}. */
function normalizeItems(input) {
  const list = Array.isArray(input) ? input : [input];
  return list.filter(Boolean).map((item) => {
    if (item && item.design) {
      return { design: item.design, data: item.data || {}, filename: item.filename };
    }
    return { design: item, data: item.data || {}, filename: item.filename };
  });
}

/**
 * PDF for one certificate or a batch.
 *   await toPDF({ design, data })                    → single page
 *   await toPDF([{design, data}, {design, data}])    → one page each
 */
export async function toPDF(designs, opts = {}) {
  const items = normalizeItems(designs);
  if (!items.length) throw new Error('toPDF: nothing to render');
  const scale = num(opts.scale, 3);
  const quality = num(opts.quality, 0.95);
  const pages = [];
  for (const item of items) {
    const design = normalizeDesign(item.design);
    const canvas = await renderToCanvas(design, item.data, { ...opts, scale });
    const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
    const jpeg = new Uint8Array(await blob.arrayBuffer());
    pages.push({
      jpeg,
      width: canvas.width,
      height: canvas.height,
      ptWidth: design.width * 0.75,
      ptHeight: design.height * 0.75,
    });
    if (opts.onProgress) opts.onProgress(pages.length, items.length);
  }
  return buildPDF(pages, { title: opts.title });
}

/* ─────────────────────────────── ZIP (store) ─────────────────────────────── */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const d = date || new Date();
  const time = ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | ((d.getSeconds() / 2) & 0x1f);
  const day = (((d.getFullYear() - 1980) & 0x7f) << 9) | (((d.getMonth() + 1) & 0x0f) << 5) | (d.getDate() & 0x1f);
  return { time, day };
}

/** Store-only ZIP (PNGs are already compressed). UTF-8 names flagged for Arabic. */
function buildZIP(files) {
  const encoder = new TextEncoder();
  const parts = [];
  let length = 0;
  const push = (u8) => { parts.push(u8); length += u8.length; };
  const central = [];
  const { time, day } = dosDateTime(new Date());

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const ascii = /^[\x20-\x7e]*$/.test(file.name);
    const flags = ascii ? 0 : 0x0800;
    const crc = crc32(file.data);
    const offset = length;

    const header = new Uint8Array(30 + nameBytes.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, flags, true);
    view.setUint16(8, 0, true);
    view.setUint16(10, time, true);
    view.setUint16(12, day, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, file.data.length, true);
    view.setUint32(22, file.data.length, true);
    view.setUint16(26, nameBytes.length, true);
    view.setUint16(28, 0, true);
    header.set(nameBytes, 30);
    push(header);
    push(file.data);

    central.push({ nameBytes, flags, crc, size: file.data.length, offset });
  }

  const centralStart = length;
  for (const entry of central) {
    const record = new Uint8Array(46 + entry.nameBytes.length);
    const view = new DataView(record.buffer);
    view.setUint32(0, 0x02014b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 20, true);
    view.setUint16(8, entry.flags, true);
    view.setUint16(10, 0, true);
    view.setUint16(12, time, true);
    view.setUint16(14, day, true);
    view.setUint32(16, entry.crc, true);
    view.setUint32(20, entry.size, true);
    view.setUint32(24, entry.size, true);
    view.setUint16(28, entry.nameBytes.length, true);
    view.setUint16(30, 0, true);
    view.setUint16(32, 0, true);
    view.setUint16(34, 0, true);
    view.setUint16(36, 0, true);
    view.setUint32(38, 0, true);
    view.setUint32(42, entry.offset, true);
    record.set(entry.nameBytes, 46);
    push(record);
  }
  const centralSize = length - centralStart;

  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, central.length, true);
  endView.setUint16(10, central.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, centralStart, true);
  push(end);

  return new Blob(parts, { type: 'application/zip' });
}

function uniqueName(name, used) {
  if (!used.has(name)) { used.add(name); return name; }
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let i = 2;
  let candidate = `${stem} (${i})${ext}`;
  while (used.has(candidate)) { i += 1; candidate = `${stem} (${i})${ext}`; }
  used.add(candidate);
  return candidate;
}

/**
 * ZIP of one PNG per certificate (§3.6): `اسم-الرقم.png`, sanitised, duplicates
 * numbered. Resolves with a Blob.
 */
export async function toZIP(designs, opts = {}) {
  const items = normalizeItems(designs);
  if (!items.length) throw new Error('toZIP: nothing to render');
  const scale = num(opts.scale, 3);
  const files = [];
  const used = new Set();
  for (const item of items) {
    const canvas = await renderToCanvas(item.design, item.data, { ...opts, scale });
    const blob = await canvasToBlob(canvas, 'image/png');
    const data = new Uint8Array(await blob.arrayBuffer());
    const name = uniqueName(sanitizeFilename(item.filename || `${fileBaseName(item.data)}.png`), used);
    files.push({ name, data });
    if (opts.onProgress) opts.onProgress(files.length, items.length);
  }
  return buildZIP(files);
}

/* ─────────────────────────────── print ─────────────────────────────── */

/**
 * Open a print window holding a single JPEG at 100% width, RTL, page size = the
 * design (§3.6). Returns the window, or null when popups are blocked.
 */
export async function print(design, data = {}, opts = {}) {
  if (!isBrowser) throw new Error('print needs a browser');
  const win = window.open('', '_blank');
  if (!win) return null;
  const d = normalizeDesign(design);
  const url = await toDataURL(d, data, { scale: num(opts.scale, 3), quality: 0.95, type: 'image/jpeg' });
  const title = (data.name || d.title || 'شهادة').replace(/[<>&]/g, '');
  const page = `${pdfNumber(d.width * 0.75)}pt ${pdfNumber(d.height * 0.75)}pt`;
  win.document.open();
  win.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
<title>${title}</title>
<style>
  @page { size: ${page}; margin: 8mm; }
  html, body { margin: 0; padding: 0; background: #fff; }
  img { display: block; width: 100%; height: auto; }
  @media print { img { width: 100%; } }
</style></head><body><img src="${url}" alt="${title}" onload="setTimeout(function(){window.focus();window.print();},60)"></body></html>`);
  win.document.close();
  return win;
}

/** Trigger a browser download for a Blob (used by the test page and by integrators). */
export function saveBlob(blob, filename) {
  if (!isBrowser) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* ───────────────────────── design warnings (§3.9) ───────────────────────── */

function elementLabel(el) {
  if (el.field && el.field !== 'custom') return el.field;
  return el.type === 'image' ? 'صورة' : 'نص';
}

function shorten(text, max = 24) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

/**
 * The three live checks of §3.9, as Arabic strings ready to list in the editor.
 */
export function designWarnings(design, data = {}) {
  const d = normalizeDesign(design);
  const warnings = [];

  for (const el of d.elements) {
    if (el.hidden) continue;
    if (el.x < 0 || el.y < 0 || el.x + el.w > 100.5 || el.y + el.h > 100.5) {
      warnings.push(`عنصر خارج حدود الشهادة (${elementLabel(el)})`);
    }
  }

  let ctx = null;
  if (isBrowser) {
    ctx = document.createElement('canvas').getContext('2d');
  }
  for (const el of d.elements) {
    if (el.hidden || el.type !== 'text' || !ctx) continue;
    const text = elementText(el, data);
    if (!text.trim()) continue;
    const size = typeSize(el, d);
    const font = fontString(el, size);
    ctx.font = font;
    applySpacing(ctx, num(el.letterSpacing, 0));
    const boxW = px(el.w, d.width);
    const lines = wrapLines(ctx, text, boxW, num(el.letterSpacing, 0), font);
    const estimated = lines.length * size * el.lineHeight;
    const available = px(el.h, d.height) + size;
    if (estimated > available) {
      warnings.push(`النص "${shorten(text)}" أكبر من المساحة المخصصة`);
    }
  }

  const visible = d.elements.filter((el) => !el.hidden);
  for (let i = 0; i < visible.length; i += 1) {
    for (let j = i + 1; j < visible.length; j += 1) {
      const a = visible[i];
      const b = visible[j];
      const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (overlapX > 0 && overlapY > 0
        && overlapX / Math.min(a.w, b.w) > 0.02
        && overlapY / Math.min(a.h, b.h) > 0.02) {
        warnings.push(`يوجد تداخل بين عنصرين (${elementLabel(a)} / ${elementLabel(b)})`);
      }
    }
  }

  return warnings;
}

/* ─────────────────────────────── meta ─────────────────────────────── */

export const VERSION = '1.0.0';

export default {
  VERSION,
  render,
  renderToCanvas,
  toPNG,
  toJPG,
  toDataURL,
  toPDF,
  toZIP,
  print,
  saveBlob,
  designWarnings,
  typeSize,
  TYPE_REFERENCE_WIDTH,
  createDefaultDesign,
  designFromImage,
  DEFAULT_DESIGN,
  normalizeDesign,
  elementText,
  wrapLines,
  loadImage,
  forgetImage,
  setDefaultLogo,
  getDefaultLogo,
  formatDate,
  fileBaseName,
  sanitizeFilename,
  FONTS,
  PAGE_SIZES,
  ELEMENT_DEFAULTS,
  IDENTITY_DEFAULTS,
  SWATCHES,
  DEFAULT_BODY,
  PLACEHOLDERS,
  FEMININE,
  TEXT_FIELDS,
  ready,
};
