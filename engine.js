// Hands conversions to a small pool of workers so the page stays responsive.
import { ConvertError, plan } from './converter.js';

const canUseWorkers = typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap !== 'undefined';
const lowMemory = (navigator.deviceMemory || 8) <= 4;
export const poolSize = canUseWorkers ? Math.max(1, Math.min(lowMemory ? 2 : 4, (navigator.hardwareConcurrency || 2) - 1)) : 1;

const idle = [], waiting = [];
let created = 0, nextId = 0;

function acquire() {
  if (idle.length) return Promise.resolve(idle.pop());
  if (created < poolSize) {
    created++;
    return Promise.resolve(new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }));
  }
  return new Promise(resolve => waiting.push(resolve));
}
function releaseWorker(w) { const next = waiting.shift(); next ? next(w) : idle.push(w); }

function ask(worker, message, transfer = []) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    worker.onmessage = ({ data }) => {
      if (data.id !== id) return;
      data.error ? reject(new ConvertError(data.error)) : resolve(data.result);
    };
    worker.onerror = e => { e.preventDefault?.(); reject(new ConvertError('worker')); };
    worker.postMessage({ id, ...message }, transfer);
  });
}

const isSvg = file => file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
const isGraphic = file => isSvg(file) || /\.(png|gif|bmp|ico)$/i.test(file.name) || /^image\/(png|gif|bmp)$/.test(file.type);

// <img> reads formats createImageBitmap refuses, and redraws SVG sharply at the final size.
async function decodeOnPage(file, settings) {
  const url = URL.createObjectURL(file), img = new Image();
  try {
    img.src = url;
    try { await img.decode(); } catch { throw new ConvertError('decode'); }
    const iw = img.naturalWidth, ih = img.naturalHeight;
    if (!iw || !ih) throw new ConvertError('decode');
    let w = iw, h = ih;
    if (isSvg(file)) {
      const { dw, dh } = plan(iw, ih, settings);
      w = Math.max(1, Math.round(dw)); h = Math.max(1, Math.round(dh));
    }
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) throw new ConvertError('memory');
    ctx.drawImage(img, 0, 0, w, h);
    return { canvas: c, info: { iw, ih, graphic: isGraphic(file) } };
  } finally { URL.revokeObjectURL(url); }
}

async function onPage(file, settings) {
  const { convertImage } = await import('./converter.js');
  const { canvas, info } = await decodeOnPage(file, settings);
  return convertImage(canvas, info, settings);
}

export async function convert(file, settings) {
  if (!canUseWorkers) return onPage(file, settings);
  const worker = await acquire();
  let broken = false;
  try {
    if (!isSvg(file)) {
      try { return await ask(worker, { file, info: { graphic: isGraphic(file) }, settings }); }
      catch (e) { if (e.code !== 'decode') throw e; }
    }
    const { canvas, info } = await decodeOnPage(file, settings);
    const bitmap = await createImageBitmap(canvas);
    return await ask(worker, { bitmap, info, settings }, [bitmap]);
  } catch (e) {
    if (e.code !== 'worker') throw e;
    broken = true;
    return await onPage(file, settings);
  } finally {
    if (broken) {
      worker.terminate(); created--;
      if (waiting.length) acquire().then(w => waiting.shift()?.(w));
    } else releaseWorker(worker);
  }
}

// Small thumbnail, so a list of 12-megapixel photos does not hold every one of them decoded.
let thumbChain = Promise.resolve();
export function thumbnail(file) {
  const job = thumbChain.then(async () => {
    if (isSvg(file) || typeof createImageBitmap === 'undefined') return null;
    const bmp = await createImageBitmap(file);
    const r = Math.min(1, 144 / Math.min(bmp.width, bmp.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.min(400, bmp.width * r)); c.height = Math.max(1, Math.min(400, bmp.height * r));
    const ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high';
    const fit = Math.max(c.width / bmp.width, c.height / bmp.height), w = bmp.width * fit, h = bmp.height * fit;
    ctx.drawImage(bmp, (c.width - w) / 2, (c.height - h) / 2, w, h);
    bmp.close();
    return new Promise(res => c.toBlob(res, 'image/png'));
  }).catch(() => null);
  thumbChain = job;
  return job;
}
