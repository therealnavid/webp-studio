import { convertImage } from './converter.js';

self.onmessage = async ({ data: { id, file, bitmap, info, settings } }) => {
  let source = bitmap;
  try {
    if (!source) {
      try { source = await createImageBitmap(file); }
      catch { self.postMessage({ id, error: 'decode' }); return; }
      info = { ...info, iw: source.width, ih: source.height };
    }
    self.postMessage({ id, result: await convertImage(source, info, settings) });
  } catch (e) {
    self.postMessage({ id, error: e.code || 'memory' });
  } finally {
    source?.close?.();
  }
};
