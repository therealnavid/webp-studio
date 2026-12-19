# WebP Studio – Free Online WebP Converter & Image Optimizer

**English** | [فارسی](README.fa.md)

Convert JPG and PNG to WebP online, compress images in bulk, resize product photos and remove simple logo backgrounds. WebP Studio is a free, open-source, bilingual browser-based image optimizer for WordPress and online stores. No image uploads required.

[Free online WebP converter](https://therealnavid.github.io/webp-studio/en/) · [Persian tool](https://therealnavid.github.io/webp-studio/) · [Releases](https://github.com/therealnavid/webp-studio/releases) · [MIT License](LICENSE)

## Features

- Parallel batch conversion. Add images by dropping them anywhere, pasting, or choosing files or a folder; download one by one or as a ZIP.
- A real before/after sample on the start screen, and quick presets for product, category, icon and banner images.
- Live before/after preview with a divider and zoom. The selected image is converted again whenever a setting changes.
- Lossy, lossless and automatic compression (automatic tries both for PNG and SVG graphics and keeps the smaller file).
- Quality, size limit, longest side, custom width and height; fit, center crop, padding and stretch; optional upscaling prevention.
- Plain background removal with the color detected from the corners or picked by hand, tolerance and soft edges.
- Settings for all images or just one, built-in and saved presets, batch naming and web-friendly file names.
- Persian and English, light and dark mode, offline PWA support.

## Usage

1. Open the online app and select or drop images.
2. Choose quality, dimensions and other options.
3. Convert all or individual images; compare and download the results.

### Removing a logo background

Choose a removal color under Logo background removal, set the output background to Transparent, then convert. Start with tolerance 20 and soft edge range 15; adjust as needed. Keep edge-connected removal enabled to protect enclosed areas of the same color, or disable it to remove enclosed background regions too. The custom color picker selects the target color. Compare the result on the checkerboard preview.

## Privacy and offline use

Image processing is local; no image uploads, account, backend or analytics. The Vazirmatn font and the WebP encoder ship with the project, so nothing is requested from other sites. After a successful online visit, the service worker caches app assets for offline use. Install through your browser if supported.

## Running locally (optional)

To run the tool locally, download the source files, open a terminal in the project folder, run `python -m http.server 8000` and visit `http://localhost:8000`. ES modules require HTTP(S); opening the HTML file directly is not supported.

## Limitations

- Uses the browser's own WebP encoder. Browsers without one, and lossless mode, use libwebp (WebAssembly). Animated images become static and decoding depends on browser support.
- Automatic compression only tries lossless up to 4 megapixels, because it is slow on large pictures.
- Color-based removal is intended for solid logo backgrounds, not AI segmentation. Similar foreground colors and gradients may be affected; soft edges are approximate.
- Target file size is best effort via quality adjustment, with a warning when unattainable.
- Output is limited to 40 million pixels and 16383 px per side. Large batches or removal jobs may exhaust memory; ZIP32 has a 4 GB limit.
- Center crop only; inner padding is relative to the canvas. No-upscale may reduce requested dimensions. Metadata is not preserved.

## Project structure

No build step. `app.js` is the interface, `engine.js` the queue and workers, `converter.js` the image processing and `i18n.js` the texts. Raise the version in `sw.js` whenever you change a file.

## Feedback and contributions

Report bugs or suggest improvements through [GitHub Issues](https://github.com/therealnavid/webp-studio/issues). Pull requests are welcome.

## License

Free and open-source under the [MIT License](LICENSE). The encoder in `vendor` (jSquash and libwebp) and the font in `fonts` (Vazirmatn, OFL) keep their own licenses.
