// Image processing. Runs inside worker.js, or on the page when OffscreenCanvas is missing.
// Nothing here touches the network except loading the bundled encoder in ./vendor.

export const MAX_SIDE = 16383;
export const MAX_PIXELS = 40000000;
// Lossless encoding is slow on large pictures, so "auto" only tries it below this size.
const AUTO_LOSSLESS_PIXELS = 4000000;

export class ConvertError extends Error {
  constructor(code) { super(code); this.code = code; }
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function context(canvas, options) {
  const ctx = canvas.getContext('2d', options);
  if (!ctx) throw new ConvertError('memory');
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

// Output canvas size (w, h) and the size the picture is drawn at (dw, dh).
export function plan(iw, ih, s) {
  let w = Number(s.width) || 0, h = Number(s.height) || 0;
  if (!w && !h) { w = iw; h = ih; }
  else if (!w) w = Math.round(h * iw / ih);
  else if (!h) h = Math.round(w * ih / iw);

  if (s.mode === 'fit') {
    const r = Math.min(w / iw, h / ih, s.noUpscale ? 1 : Infinity);
    w = Math.round(iw * r); h = Math.round(ih * r);
  } else if (s.noUpscale) {
    const r = Math.min(1, iw / w, ih / h);
    w = Math.round(w * r); h = Math.round(h * r);
  }
  const maxSide = Number(s.maxSide) || 0;
  if (maxSide > 0) {
    const r = Math.min(1, maxSide / Math.max(w, h));
    w = Math.round(w * r); h = Math.round(h * r);
  }
  w = Math.max(1, w); h = Math.max(1, h);
  if (w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_PIXELS) throw new ConvertError('tooLarge');

  const p = Math.min(.4, Math.max(0, Number(s.padding) / 100 || 0));
  const aw = w * (1 - 2 * p), ah = h * (1 - 2 * p);
  let dw = aw, dh = ah;
  if (s.mode !== 'stretch') {
    const r = Math[s.mode === 'crop' ? 'max' : 'min'](aw / iw, ah / ih);
    dw = iw * r; dh = ih * r;
  }
  return { w, h, aw, ah, dw, dh };
}

// Background colour guessed from the four corners: the corner closest to the others wins.
// Returns null when the corners are already transparent.
export function cornerColor(data, w, h) {
  const at = (x, y) => { const j = (y * w + x) * 4; return [data[j], data[j + 1], data[j + 2], data[j + 3]]; };
  const corners = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)].filter(c => c[3] > 127);
  if (!corners.length) return null;
  const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  let best = corners[0], bestSum = Infinity;
  for (const c of corners) {
    const sum = corners.reduce((n, o) => n + gap(c, o), 0);
    if (sum < bestSum) { best = c; bestSum = sum; }
  }
  return best.slice(0, 3);
}

// Colour-key removal with optional four-connected edge flood fill.
// Distances use normalized RGB Euclidean distance; soft pixels are decontaminated.
export function removeBackground(data, w, h, s) {
  let rgb;
  if (s.removeBg === 'auto') {
    rgb = cornerColor(data, w, h);
    if (!rgb) return;
  } else {
    const hex = s.removeBg === 'white' ? '#ffffff' : s.removeBg === 'black' ? '#000000' : s.removeColor;
    if (!/^#[0-9a-f]{6}$/i.test(hex || '')) throw new ConvertError('color');
    rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  }
  const clamp = (v, d) => Math.max(0, Math.min(100, Number.isFinite(Number(v)) ? Number(v) : d));
  const tol = clamp(s.tolerance, 20), soft = clamp(s.feather, 15), outer = Math.min(100, tol + soft);
  const n = w * h;
  const distance = i => Math.hypot(data[i * 4] - rgb[0], data[i * 4 + 1] - rgb[1], data[i * 4 + 2] - rgb[2]) / 4.4167295593;
  const eligible = i => data[i * 4 + 3] === 0 || distance(i) <= outer;

  function erase(i) {
    const j = i * 4;
    if (!data[j + 3]) return;
    const d = distance(i);
    if (d > outer) return;
    const a = d <= tol ? 0 : Math.min(1, (d - tol) / (outer - tol || 1));
    if (a > 0 && a < 1) {
      for (let k = 0; k < 3; k++) data[j + k] = Math.max(0, Math.min(255, (data[j + k] - rgb[k] * (1 - a)) / a));
    }
    data[j + 3] = Math.round(data[j + 3] * a);
  }

  if (s.edgeOnly === false) { for (let i = 0; i < n; i++) erase(i); return; }

  const seen = new Uint8Array(n), queue = new Uint32Array(n);
  let head = 0, tail = 0;
  const push = i => { if (!seen[i]) { seen[i] = 1; if (eligible(i)) queue[tail++] = i; } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (head < tail) {
    const i = queue[head++], x = i % w;
    erase(i);
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < n - w) push(i + w);
  }
}

// ---- Encoding ----

let nativeWebp; // undefined until the first attempt; false where the browser cannot write WebP (Safari)
let wasmEncoder;

async function wasmEncode(pixels, options) {
  wasmEncoder ??= import('./vendor/webp_enc.js')
    .then(m => m.default({ noInitialRun: true, locateFile: f => new URL('./vendor/' + f, import.meta.url).href }))
    .catch(() => { wasmEncoder = undefined; throw new ConvertError('encoder'); });
  const module = await wasmEncoder;
  const out = module.encode(pixels.data, pixels.width, pixels.height, {
    quality: 75, target_size: 0, target_PSNR: 0, method: 4, sns_strength: 50, filter_strength: 60,
    filter_sharpness: 0, filter_type: 1, partitions: 0, segments: 4, pass: 1, show_compressed: 0,
    preprocessing: 0, autofilter: 0, partition_limit: 0, alpha_compression: 1, alpha_filtering: 1,
    alpha_quality: 100, lossless: 0, exact: 0, image_hint: 0, emulate_jpeg_size: 0, thread_level: 0,
    low_memory: 0, near_lossless: 100, use_delta_palette: 0, use_sharp_yuv: 0, ...options,
  });
  if (!out) throw new ConvertError('encoder');
  return new Blob([out], { type: 'image/webp' });
}

async function encodeLossy(canvas, ctx, q) {
  if (nativeWebp !== false) {
    // Chromium switches to lossless at exactly 1, which is not what "quality 100" means here.
    const quality = Math.min(q, .999);
    const blob = canvas.convertToBlob
      ? await canvas.convertToBlob({ type: 'image/webp', quality })
      : await new Promise(r => canvas.toBlob(r, 'image/webp', quality));
    nativeWebp = blob?.type === 'image/webp';
    if (nativeWebp) return blob;
  }
  return wasmEncode(ctx.getImageData(0, 0, canvas.width, canvas.height), { quality: q * 100 });
}

// Highest quality that fits in `limit` bytes. File size grows roughly exponentially with
// quality, so interpolating on log(size) lands close in a few tries instead of ten.
async function fitToSize(encode, first, q, limit) {
  let low = .01, high = q, lowSize = null, highSize = first.size, best = null, bestQ = low;
  for (let i = 0; i < 7 && high - low > .01; i++) {
    const from = Math.log(lowSize ?? highSize * .08), to = Math.log(highSize);
    let mid = low + (high - low) * (Math.log(limit * .97) - from) / (to - from || 1);
    const margin = (high - low) * .08;
    mid = Math.min(high - margin, Math.max(low + margin, mid));
    const blob = await encode(mid);
    if (blob.size <= limit) {
      best = blob; bestQ = low = mid; lowSize = blob.size;
      if (blob.size >= limit * .93) break;
    } else { high = mid; highSize = blob.size; }
  }
  return best ? { blob: best, q: bestQ } : { blob: await encode(.01), q: .01 };
}

/**
 * @param source  ImageBitmap or canvas holding the decoded picture
 * @param info    { iw, ih, graphic } natural size, and whether the file is a PNG/SVG-like graphic
 * @param s       settings
 */
export async function convertImage(source, info, s) {
  const { iw, ih } = info;
  const { w, h, aw, ah, dw, dh } = plan(iw, ih, s);
  const canvas = makeCanvas(w, h), ctx = context(canvas);

  if (s.background !== 'transparent') {
    ctx.fillStyle = s.background === 'white' ? '#fff' : s.color;
    ctx.fillRect(0, 0, w, h);
  }
  let drawn = source, removal = null;
  if (s.removeBg && s.removeBg !== 'none') {
    const r = Math.min(1, Math.max(dw / source.width, dh / source.height), Math.sqrt(MAX_PIXELS / (source.width * source.height)), MAX_SIDE / Math.max(source.width, source.height));
    removal = makeCanvas(Math.max(1, Math.floor(source.width * r)), Math.max(1, Math.floor(source.height * r)));
    const rc = context(removal, { willReadFrequently: true });
    rc.drawImage(source, 0, 0, removal.width, removal.height);
    const pixels = rc.getImageData(0, 0, removal.width, removal.height);
    removeBackground(pixels.data, pixels.width, pixels.height, s);
    rc.putImageData(pixels, 0, 0);
    drawn = removal;
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect((w - aw) / 2, (h - ah) / 2, aw, ah);
  ctx.clip();
  ctx.drawImage(drawn, (w - dw) / 2, (h - dh) / 2, dw, dh);
  ctx.restore();
  if (removal) removal.width = removal.height = 1;

  const limit = (Number(s.target) || 0) * 1024;
  const wantLossless = s.encoding === 'lossless' ||
    (s.encoding === 'auto' && info.graphic && w * h <= AUTO_LOSSLESS_PIXELS);
  let result = null;

  if (wantLossless) {
    try {
      const blob = await wasmEncode(ctx.getImageData(0, 0, w, h), { lossless: 1, quality: 75 });
      result = { blob, q: 1, lossless: true };
    } catch (e) {
      if (s.encoding === 'lossless') throw e; // "auto" can still use lossy
    }
  }
  if (s.encoding !== 'lossless') {
    const encode = q => encodeLossy(canvas, ctx, q);
    const q = Math.min(1, Math.max(.01, Number(s.quality) / 100 || .85));
    let lossy = { blob: await encode(q), q };
    const losslessWins = result && result.blob.size <= lossy.blob.size;
    if (!losslessWins && limit > 0 && lossy.blob.size > limit && !(result && result.blob.size <= limit)) {
      lossy = await fitToSize(encode, lossy.blob, q, limit);
    }
    const losslessFits = result && limit > 0 && result.blob.size <= limit && lossy.blob.size > limit;
    if (!losslessWins && !losslessFits) result = { ...lossy, lossless: false };
  }
  canvas.width = canvas.height = 1;
  return { ...result, w, h, iw, ih, missed: limit > 0 && result.blob.size > limit };
}
