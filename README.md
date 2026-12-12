# WebP Studio – Free Online WebP Converter & Image Optimizer

**English** | [فارسی](README.fa.md)

Convert JPG and PNG to WebP online, compress images in bulk, resize product photos and remove simple logo backgrounds. WebP Studio is a free, open-source, bilingual browser-based image optimizer for WordPress and online stores. No image uploads required.

[Free online WebP converter](https://therealnavid.github.io/webp-studio/en/) · [Persian tool](https://therealnavid.github.io/webp-studio/) · [Releases](https://github.com/therealnavid/webp-studio/releases) · [MIT License](LICENSE)

## Features

- Batch conversion to static WebP, drag and drop, individual downloads and ZIP export.
- Adjustable quality, target file size, custom dimensions and longest-side presets from 64 to 4096 px.
- Fit, center crop, padding and stretch; optional upscaling prevention.
- Transparent or colored output backgrounds; logo background removal (white, black or custom color), tolerance, soft edges and optional edge-connected removal.
- Filename prefix, suffix and numbering; per-image settings, comparison and compression statistics.
- Saved preferences and presets, Persian/English, Vazirmatn Persian typography, light/dark mode and offline PWA support.

## Usage

1. Open the online app and select or drop images.
2. Choose quality, dimensions and other options.
3. Convert all or individual images; compare and download the results.

### Removing a logo background

Choose a removal color under Logo background removal, set the output background to Transparent, then convert. Start with tolerance 20 and soft edge range 15; adjust as needed. Keep edge-connected removal enabled to protect enclosed areas of the same color, or disable it to remove enclosed background regions too. The custom color picker selects the target color. Compare the result on the checkerboard preview.

## Privacy and offline use

Image processing is local; no image uploads, account, backend or analytics. Persian typography requests Vazirmatn from Google Fonts when available and otherwise uses fallback fonts. After a successful online visit, the service worker caches app assets for offline use. Install through your browser if supported.

## Running locally (optional)

To run the tool locally, download the source files, open a terminal in the project folder, run `python -m http.server 8000` and visit `http://localhost:8000`. ES modules require HTTP(S); opening the HTML file directly is not supported.

## Limitations

- Uses native Canvas WebP encoding, not advanced lossless encoding; animated images become static and decoding depends on browser support.
- Color-based removal is intended for solid logo backgrounds, not AI segmentation. Similar foreground colors and gradients may be affected; soft edges are approximate.
- Target file size is best effort via quality adjustment, with a warning when unattainable.
- Output is limited to 40 million pixels and 16383 px per side. Large batches or removal jobs may exhaust memory; ZIP32 has a 4 GB limit.
- Center crop only; inner padding is relative to the canvas. No-upscale may reduce requested dimensions. Metadata is not preserved.
- Large batches are processed sequentially and may take some time.

## Latest release

Version 1.1.1 introduces dedicated English and Persian pages, improved documentation and expanded help. Existing conversion features are unchanged. See [all releases](https://github.com/therealnavid/webp-studio/releases) for details.

## Feedback and contributions

Report bugs or suggest improvements through [GitHub Issues](https://github.com/therealnavid/webp-studio/issues). Pull requests are welcome.

## License

Free and open-source under the [MIT License](LICENSE).
