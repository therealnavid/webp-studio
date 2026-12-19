import { convert, thumbnail, poolSize } from './engine.js';
import { makeZip } from './zip.js';
import { en, fa } from './i18n.js';

const $ = id => document.getElementById(id);

// ---- Storage, language, formatting ----

function load(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function save(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode */ } }

let lang = document.documentElement.lang === 'en' ? 'en' : 'fa';
const t = (key, vars = {}) => ((lang === 'fa' ? fa : en)[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
const num = (n, digits = 0) => new Intl.NumberFormat(lang === 'fa' ? 'fa-IR' : 'en-US', { maximumFractionDigits: digits }).format(n);
const percent = r => lang === 'fa' ? num(r * 100) + '٪' : num(r * 100) + '%';
function size(bytes) {
  if (bytes < 1024) return `${num(bytes)} ${t('unitB')}`;
  const mb = bytes >= 1048576, v = bytes / (mb ? 1048576 : 1024);
  return `${num(v, mb ? 2 : v < 100 ? 1 : 0)} ${t(mb ? 'unitMB' : 'unitKB')}`;
}
// "Smaller" is rounded down and never claims 100%.
function change(before, after) {
  const r = after / before;
  if (r < .995) return t('smaller', { p: percent(Math.min(.99, 1 - r)) });
  return r > 1.005 ? t('bigger', { p: percent(r - 1) }) : t('same');
}

function el(tag, cls, ...children) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...children);
  return e;
}

// ---- Settings ----

const defaults = {
  encoding: 'auto', quality: 85, target: '', mode: 'fit', width: '', height: '', maxSide: '', padding: 0, noUpscale: true,
  background: 'transparent', color: '#ffffff', removeBg: 'none', removeColor: '#ffffff', tolerance: 20, feather: 15, edgeOnly: true,
  prefix: '', suffix: '', numbering: false, slug: false,
};
const fields = Object.keys(defaults);
const naming = ['prefix', 'suffix', 'numbering', 'slug'];
const moreFields = ['encoding', 'width', 'height', 'mode', 'padding', 'noUpscale', 'removeBg', 'background', ...naming]; // always shared, never need a new conversion
const builtins = {
  product: { width: 1000, height: 1000, mode: 'pad', target: 100 },
  category: { width: 400, height: 400, mode: 'pad', target: 30 },
  icon: { width: 128, height: 128, mode: 'pad', target: 10, padding: 8 },
  banner: { maxSide: 1920, target: 200 },
};

// Older versions stored 0 for "unlimited"; an empty box says it better.
function normalize(s) {
  const out = { ...defaults, ...s };
  for (const k of ['target', 'width', 'height', 'maxSide']) if (!(Number(out[k]) > 0)) out[k] = '';
  return out;
}
let shared = normalize(load('settings', {}));
let presets = load('presets', {});
let presetValue = '';

const control = k => $(k) || document.querySelector(`input[name="${k}"]`);
function readField(k) {
  const e = control(k);
  if (e.type === 'radio') return document.querySelector(`input[name="${k}"]:checked`)?.value ?? defaults[k];
  return e.type === 'checkbox' ? e.checked : e.value;
}
function writeField(k, v) {
  const e = control(k);
  if (e.type === 'radio') document.querySelectorAll(`input[name="${k}"]`).forEach(r => { r.checked = r.value === v; });
  else if (e.type === 'checkbox') e.checked = Boolean(v);
  else e.value = v;
}

const effective = it => ({ ...(it?.override ?? shared), ...Object.fromEntries(naming.map(k => [k, shared[k]])) });
const keyOf = it => { const s = effective(it); return JSON.stringify(fields.filter(k => !naming.includes(k)).map(k => String(s[k]))); };

function showSettings() {
  const s = effective(selected);
  for (const k of fields) writeField(k, s[k]);
  $('scopeAll').checked = !selected?.override;
  $('scopeOne').checked = Boolean(selected?.override);
  syncSettings();
}
function syncSettings() {
  const s = effective(selected), show = (id, on) => { $(id).hidden = !on; };
  $('qualityOut').textContent = num(s.quality);
  $('toleranceOut').textContent = num(s.tolerance);
  $('featherOut').textContent = num(s.feather);
  $('paddingOut').textContent = percent(s.padding / 100);
  $('encodingHelp').textContent = t({ auto: 'encAutoHelp', lossy: 'encLossyHelp', lossless: 'encLosslessHelp' }[s.encoding]);
  show('qualityField', s.encoding !== 'lossless');
  show('modeField', Number(s.width) > 0 && Number(s.height) > 0);
  show('colorField', s.background === 'custom');
  show('removeOptions', s.removeBg !== 'none');
  show('removeColorField', s.removeBg === 'custom');
  show('scopeField', items.length > 1);
  // Settings tucked under "More settings" that differ from the defaults, so they are not forgotten.
  const changed = moreFields.filter(k => String(s[k]) !== String(defaults[k])).length;
  $('moreCount').textContent = changed ? t('changed', { n: num(changed) }) : '';
  document.querySelectorAll('[data-side]').forEach(b => b.setAttribute('aria-pressed', String(String(s.maxSide) === b.dataset.side)));
  const sample = selected ?? items[0];
  $('nameExample').textContent = nameFor(sample?.file.name ?? 'My Photo.jpg', shared, sample ? items.indexOf(sample) : 0);
}
function settingsChanged(changes) {
  const own = {}, common = {};
  for (const [k, v] of Object.entries(changes)) (selected?.override && !naming.includes(k) ? own : common)[k] = v;
  if (selected?.override) selected.override = { ...selected.override, ...own };
  shared = { ...shared, ...common };
  save('settings', shared);
  if (!batch) say('');
  syncSettings();
  refresh();
  livePreview();
}

for (const k of fields) {
  const nodes = control(k).type === 'radio' ? document.querySelectorAll(`input[name="${k}"]`) : [control(k)];
  nodes.forEach(n => n.addEventListener('input', () => { leavePreset(); settingsChanged({ [k]: readField(k) }); }));
}
document.querySelectorAll('[data-side]').forEach(b => b.addEventListener('click', () => {
  $('maxSide').value = b.dataset.side;
  leavePreset();
  settingsChanged({ maxSide: b.dataset.side });
}));
$('scopeAll').addEventListener('change', () => { if (selected) selected.override = null; showSettings(); refresh(); livePreview(); });
$('scopeOne').addEventListener('change', () => { if (selected) selected.override = { ...shared }; showSettings(); refresh(); });

function applyPreset(value) {
  presetValue = value;
  const i = value.indexOf(':'), type = value.slice(0, i), name = value.slice(i + 1);
  settingsChanged(normalize(type === 'builtin' ? builtins[name] : presets[name]));
  renderPresets();
  showSettings();
}
function renderPresets() {
  const box = $('presetChips'), chips = [];
  const chip = (label, value) => {
    const b = el('button', 'chip', label);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(value === presetValue));
    b.addEventListener('click', () => applyPreset(value));
    return b;
  };
  for (const k of Object.keys(builtins)) chips.push(chip(t(k), 'builtin:' + k));
  for (const name of Object.keys(presets)) {
    const x = el('button', 'chipRemove');
    x.type = 'button';
    x.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 5l6 6M11 5l-6 6"/></svg>';
    x.setAttribute('aria-label', t('deletePreset', { name }));
    x.addEventListener('click', () => {
      const { [name]: _, ...rest } = presets;
      presets = rest;
      if (presetValue === 'custom:' + name) presetValue = '';
      save('presets', presets);
      renderPresets();
    });
    const own = chip(name, 'custom:' + name);
    chips.push(el('span', 'chipGroup' + (own.getAttribute('aria-pressed') === 'true' ? ' on' : ''), own, x));
  }
  box.replaceChildren(...chips);
}
// A preset stays highlighted until one of its values is changed by hand.
function leavePreset() { if (presetValue) { presetValue = ''; renderPresets(); } }
$('savePreset').addEventListener('click', () => { $('presetName').value = ''; $('presetDialog').showModal(); });
$('presetDialog').addEventListener('close', () => {
  const name = $('presetName').value.trim();
  if ($('presetDialog').returnValue !== 'save' || !name) return;
  presets = { ...presets, [name]: effective(selected) };
  save('presets', presets);
  presetValue = 'custom:' + name;
  renderPresets();
});
$('presetCancel').addEventListener('click', () => $('presetDialog').close('cancel'));
$('reset').addEventListener('click', () => { presetValue = ''; settingsChanged(defaults); renderPresets(); showSettings(); });

// ---- Images ----

let items = [], selected = null, batch = null, live = 0, zipping = false;

function nameFor(original, s, index) {
  let base = s.numbering ? String(index + 1).padStart(3, '0') : original.replace(/\.[^.]+$/, '');
  let name = `${s.prefix}${base}${s.suffix}`.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');
  if (s.slug) name = name.toLowerCase().replace(/[^\p{L}\p{M}\p{N}‌]+/gu, '-').replace(/^-+|-+$/g, '');
  return (name || 'image') + '.webp';
}
const outName = it => nameFor(it.file.name, shared, items.indexOf(it));
const isFresh = it => it.result && it.key === keyOf(it);
const needsWork = it => !isFresh(it) && !(it.error && it.key === keyOf(it));

const IMAGE = /\.(png|jpe?g|jfif|webp|svg|bmp|avif|gif|ico|heic|heif|tiff?)$/i;
function add(files) {
  let skipped = 0, first = null;
  for (const file of files) {
    if (!file.type.startsWith('image/') && !IMAGE.test(file.name)) { skipped++; continue; }
    const it = { file, url: URL.createObjectURL(file), thumb: null, override: null, result: null, outUrl: null, error: null, key: null, running: false };
    it.row = makeRow(it);
    items.push(it);
    first ??= it;
    thumbnail(file).then(blob => {
      if (!items.includes(it)) return;
      it.thumb = blob ? URL.createObjectURL(blob) : it.url;
      it.row.img.src = it.thumb;
    });
  }
  say(skipped ? t('skipped', { n: num(skipped) }) : '');
  if (!first) return;
  $('list').append(...items.filter(it => !it.row.li.isConnected).map(it => it.row.li));
  if (!selected) select(first); else { syncSettings(); refresh(); }
}
function release(it) {
  for (const url of [it.url, it.outUrl, it.thumb]) if (url) URL.revokeObjectURL(url);
  it.row.li.remove();
}
function removeItem(it) {
  const i = items.indexOf(it);
  items = items.filter(x => x !== it);
  release(it);
  if (selected === it) { selected = null; select(items[Math.min(i, items.length - 1)] ?? null); }
  else { syncSettings(); refresh(); }
}
function select(it) {
  selected = it;
  zoom = 'fit'; pan = [0, 0]; split = 50;
  showSettings();
  refresh();
  livePreview(0);
}

function makeRow(it) {
  const img = el('img'); img.alt = '';
  img.addEventListener('error', () => img.classList.add('broken'));
  const name = el('bdi', 'name'), pick = el('button', 'pick', name);
  pick.type = 'button';
  const detail = el('span', 'detail'), bar = el('span', 'bar', el('i')), note = el('span', 'note');
  const result = el('strong', 'result');
  const retry = el('button', 'text'), dl = el('button', 'text'), rm = el('button', 'icon');
  for (const b of [retry, dl, rm]) b.type = 'button';
  rm.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
  const li = el('li', 'row', img, el('div', 'info', pick, detail, bar, note), result, el('div', 'rowActions', retry, dl, rm));
  pick.addEventListener('click', () => select(it));
  img.addEventListener('click', () => select(it));
  dl.addEventListener('click', () => download(it.result.blob, outName(it)));
  retry.addEventListener('click', () => { it.error = null; it.key = null; work(it); });
  rm.addEventListener('click', () => removeItem(it));
  return { li, img, name, pick, detail, bar, note, result, retry, dl, rm };
}
function errorText(it) {
  if (it.error === 'decode' && /\.hei[cf]$/i.test(it.file.name)) return t('err_heic');
  return t('err_' + it.error) === 'err_' + it.error ? t('err_memory') : t('err_' + it.error);
}
function renderRow(it, largest) {
  const { li, name, pick, detail, bar, note, result, retry, dl, rm } = it.row, r = it.result;
  li.classList.toggle('selected', it === selected);
  li.classList.toggle('running', it.running);
  li.classList.toggle('stale', Boolean(r) && !isFresh(it));
  name.textContent = it.file.name;
  pick.setAttribute('aria-label', t('select', { name: it.file.name }));
  pick.setAttribute('aria-current', String(it === selected));

  const parts = [];
  if (r) {
    parts.push(t('summary', { out: size(r.blob.size), in: size(it.file.size) }), `${num(r.w)} × ${num(r.h)}`.replace(/[٬,]/g, ''), r.lossless ? t('lossless') : t('qualityShort', { q: num(Math.round(r.q * 100)) }));
  } else parts.push(size(it.file.size));
  if (it.override) parts.push(t('own'));
  detail.replaceChildren(...parts.map(p => el('span', '', p)));

  // Fill = share of the original size that is left.
  bar.style.setProperty('--out', r ? Math.max(.01, Math.min(1, r.blob.size / it.file.size)) : 1);
  bar.classList.toggle('over', Boolean(r) && r.blob.size > it.file.size);
  bar.classList.toggle('done', Boolean(r));

  const failed = it.error && !it.running;
  result.textContent = it.running || failed ? '' : r ? change(it.file.size, r.blob.size) : '';
  result.classList.toggle('warn', Boolean(r) && r.blob.size > it.file.size * 1.005);
  const message = it.running ? t('working') : failed ? errorText(it) : !r ? t('pending') : !isFresh(it) ? t('stale') : r.missed ? t('missed') : '';
  note.textContent = message;
  note.hidden = !message;
  note.classList.toggle('warn', Boolean(failed || (r && !it.running && (r.missed || !isFresh(it)))));

  retry.textContent = t('retry'); retry.hidden = !failed;
  dl.textContent = t('download'); dl.hidden = !r || it.running;
  rm.setAttribute('aria-label', `${t('remove')} ${it.file.name}`); rm.title = t('remove');
}

function refresh() {
  const any = items.length > 0, done = items.filter(it => it.result), todo = items.filter(needsWork);
  document.body.classList.toggle('has-items', any);
  $('empty').hidden = any;
  $('viewer').hidden = $('queue').hidden = $('bar').hidden = !any;
  const largest = Math.max(1, ...items.map(it => it.file.size));
  items.forEach(it => renderRow(it, largest));

  $('count').textContent = num(items.length);
  const inSum = done.reduce((n, it) => n + it.file.size, 0), outSum = done.reduce((n, it) => n + it.result.blob.size, 0);
  $('totalSizes').textContent = done.length ? t('summary', { out: size(outSum), in: size(inSum) }) : '';
  $('totalChange').textContent = done.length ? change(inSum, outSum) : '';

  // One filled button at a time: convert while there is work, download once there is none.
  const allDone = !todo.length && !batch;
  $('convert').hidden = allDone;
  $('convert').disabled = zipping;
  $('convert').textContent = batch ? t('cancel') : todo.length === items.length ? t('convertAll') : t('convertN', { n: num(todo.length) });
  $('convert').classList.toggle('primary', !batch);
  $('zip').classList.toggle('primary', allDone);
  $('zip').disabled = !done.length || Boolean(batch) || zipping;
  $('clear').disabled = Boolean(batch) || zipping;
  renderStage();
}
function say(message) { $('status').textContent = message; }

// ---- Converting ----

async function work(it) {
  if (it.running) { it.again = true; return; }
  it.running = true;
  refresh();
  do {
    it.again = false;
    const key = keyOf(it), settings = effective(it);
    let result = null, error = null;
    try { result = await convert(it.file, settings); } catch (e) { error = e.code || 'memory'; }
    if (!items.includes(it)) return;
    if (it.outUrl) URL.revokeObjectURL(it.outUrl);
    it.result = result; it.error = error; it.key = key;
    it.outUrl = result ? URL.createObjectURL(result.blob) : null;
  } while (it.again && needsWork(it));
  it.running = false;
  refresh();
}

// The selected image follows the settings by itself, so their effect is visible right away.
function livePreview(delay = 250) {
  clearTimeout(live);
  if (!selected || batch) return;
  const it = selected;
  live = setTimeout(() => { if (items.includes(it) && needsWork(it)) work(it); }, delay);
}

$('convert').addEventListener('click', async () => {
  if (batch) { batch.stop = true; return; }
  const list = items.filter(needsWork), me = batch = { stop: false };
  let next = 0, finished = 0;
  $('progress').hidden = false; $('progress').max = list.length; $('progress').value = 0;
  say(t('progress', { i: num(0), n: num(list.length) }));
  refresh();
  await Promise.all(Array.from({ length: poolSize }, async () => {
    while (!me.stop && next < list.length) {
      const it = list[next++];
      if (items.includes(it)) await work(it);
      $('progress').value = ++finished;
      if (!me.stop) say(t('progress', { i: num(finished), n: num(list.length) }));
    }
  }));
  batch = null;
  $('progress').hidden = true;
  say(me.stop ? t('stopped') : t('finished', { ok: num(list.filter(it => it.result && items.includes(it)).length), n: num(list.length) }));
  refresh();
  livePreview();
});

function download(blob, name) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
$('zip').addEventListener('click', async () => {
  zipping = true; say(t('zipping')); refresh();
  try {
    const used = new Set();
    const files = items.filter(it => it.result).map(it => {
      const original = outName(it);
      let name = original, i = 2;
      while (used.has(name.toLowerCase())) name = original.replace(/\.webp$/i, `-${i++}.webp`);
      used.add(name.toLowerCase());
      return { name, blob: it.result.blob };
    });
    download(await makeZip(files), 'webp-studio.zip');
    say('');
  } catch { say(t('err_zip')); }
  zipping = false; refresh();
});
$('clear').addEventListener('click', () => { items.forEach(release); items = []; say(''); select(null); });

// ---- Comparison stage ----

let zoom = 'fit', pan = [0, 0], split = 50;

function renderStage() {
  const stage = $('stage'), it = selected;
  if (!it) return;
  const r = it.result, before = $('before'), after = $('after');
  if (before.getAttribute('src') !== it.url) before.src = it.url;
  if (r && after.getAttribute('src') !== it.outUrl) after.src = it.outUrl;
  if (!r) after.removeAttribute('src');
  const iw = r?.iw || before.naturalWidth, ih = r?.ih || before.naturalHeight;
  const w = r?.w || iw, h = r?.h || ih;
  // A divider only makes sense when both pictures have the same shape.
  const sameShape = !r || Math.abs(iw / ih - w / h) < .02 * (w / h) && !(Number(effective(it).padding) > 0);
  stage.classList.toggle('pair', Boolean(r) && !sameShape);
  stage.classList.toggle('only-before', !r);
  stage.classList.toggle('zoomed', zoom !== 'fit');
  stage.classList.toggle('busy', it.running);

  const box = [stage.clientWidth / (r && !sameShape ? 2 : 1), stage.clientHeight];
  const place = (img, pw, ph) => {
    const scale = zoom === 'fit' ? Math.min(box[0] / pw, box[1] / ph, 1) : zoom;
    const mx = Math.max(0, (pw * scale - box[0]) / 2), my = Math.max(0, (ph * scale - box[1]) / 2);
    const x = Math.max(-mx, Math.min(mx, pan[0])), y = Math.max(-my, Math.min(my, pan[1]));
    img.style.width = pw * scale + 'px'; img.style.height = ph * scale + 'px';
    img.style.transform = `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`;
    return [x, y];
  };
  if (w && h) {
    if (sameShape) { pan = place(before, w, h); place(after, w, h); }
    else { place(before, iw, ih); place(after, w, h); }
  }
  const cut = !r || !sameShape ? null : split, rtl = document.documentElement.dir === 'rtl';
  const left = cut === null ? '' : `inset(0 ${100 - cut}% 0 0)`, right = cut === null ? '' : `inset(0 0 0 ${cut}%)`;
  $('layerBefore').style.clipPath = rtl ? right : left;
  $('layerAfter').style.clipPath = rtl ? left : right;
  $('seam').style.left = split + '%';
  $('seam').hidden = cut === null;
  $('split').value = split; $('split').disabled = cut === null;
  $('sizeBefore').textContent = size(it.file.size);
  $('sizeAfter').textContent = r ? size(r.blob.size) : '';
  $('tagAfter').hidden = !r;
  document.querySelectorAll('[data-zoom]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.zoom === String(zoom))));
}
$('before').addEventListener('load', renderStage);
new ResizeObserver(renderStage).observe($('stage'));
$('split').addEventListener('input', () => { split = Number($('split').value); renderStage(); });
document.querySelectorAll('[data-zoom]').forEach(b => b.addEventListener('click', () => {
  zoom = b.dataset.zoom === 'fit' ? 'fit' : Number(b.dataset.zoom);
  pan = [0, 0];
  renderStage();
}));
$('stage').addEventListener('pointerdown', e => {
  if (e.button || $('stage').classList.contains('only-before') && zoom === 'fit') return;
  const stage = $('stage'), rect = stage.getBoundingClientRect(), start = [e.clientX, e.clientY], from = pan;
  const moveSeam = !stage.classList.contains('pair') && (zoom === 'fit' || Boolean(e.target.closest('#seam')));
  const move = m => {
    if (moveSeam) split = Math.max(0, Math.min(100, (m.clientX - rect.left) / rect.width * 100));
    else pan = [from[0] + m.clientX - start[0], from[1] + m.clientY - start[1]];
    renderStage();
  };
  stage.setPointerCapture(e.pointerId);
  move(e);
  stage.addEventListener('pointermove', move);
  const end = () => { stage.removeEventListener('pointermove', move); stage.removeEventListener('pointerup', end); stage.removeEventListener('pointercancel', end); };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
});

// ---- Getting files in: buttons, folder, drop anywhere, paste ----

for (const id of ['choose', 'addMore']) $(id).addEventListener('click', () => $('files').click());
$('folder').addEventListener('click', () => $('folderFiles').click());
$('folder').hidden = !('webkitdirectory' in $('folderFiles')) || matchMedia('(pointer: coarse)').matches;
for (const id of ['files', 'folderFiles']) $(id).addEventListener('change', e => { add([...e.target.files]); e.target.value = ''; });

async function filesFrom(entry) {
  if (entry.isFile) return [await new Promise((ok, no) => entry.file(ok, no))];
  const reader = entry.createReader(), out = [];
  for (;;) {
    const chunk = await new Promise((ok, no) => reader.readEntries(ok, no));
    if (!chunk.length) return out;
    for (const child of chunk) out.push(...await filesFrom(child));
  }
}
let dragDepth = 0;
const hasFiles = e => [...(e.dataTransfer?.types ?? [])].includes('Files');
addEventListener('dragenter', e => { if (hasFiles(e)) { dragDepth++; document.body.classList.add('dragging'); } });
addEventListener('dragleave', e => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); } });
addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('drop', async e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0; document.body.classList.remove('dragging');
  const files = [...e.dataTransfer.files];
  const entries = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.some(x => x.isDirectory)) return add(files);
  const found = await Promise.all(entries.map(x => filesFrom(x).catch(() => [])));
  add(found.flat());
});
addEventListener('paste', e => { const files = [...(e.clipboardData?.files ?? [])]; if (files.length) { e.preventDefault(); add(files); } });

// ---- Start-screen sample ----

function setDemo(value) {
  const v = Math.max(0, Math.min(100, value));
  $('demo').style.setProperty('--split', v + '%');
  $('demoSplit').value = v;
}
$('demoSplit').addEventListener('input', () => setDemo(Number($('demoSplit').value)));
$('demoFrame').addEventListener('pointerdown', e => {
  if (e.button) return;
  const frame = $('demoFrame'), rect = frame.getBoundingClientRect();
  const move = m => setDemo((m.clientX - rect.left) / rect.width * 100);
  frame.setPointerCapture(e.pointerId);
  move(e);
  frame.addEventListener('pointermove', move);
  const end = () => { frame.removeEventListener('pointermove', move); frame.removeEventListener('pointerup', end); frame.removeEventListener('pointercancel', end); };
  frame.addEventListener('pointerup', end);
  frame.addEventListener('pointercancel', end);
});

// ---- Language, theme, start ----

function localize() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-t]').forEach(e => { e.textContent = t(e.dataset.t); });
  document.querySelectorAll('[data-label]').forEach(e => e.setAttribute('aria-label', t(e.dataset.label)));
  document.querySelectorAll('[data-hint]').forEach(e => { e.placeholder = t(e.dataset.hint); });
  document.querySelectorAll('[data-side]').forEach(b => { if (b.dataset.side) b.textContent = num(b.dataset.side).replace(/[٬,]/g, ''); });
  // The help article exists in one language per page.
  const article = document.querySelector('.seo-content');
  article.hidden = article.lang !== lang;
  document.querySelectorAll('[data-bytes]').forEach(e => { e.textContent = size(Number(e.dataset.bytes)); });
  const [demoIn, demoOut] = [...document.querySelectorAll('#demo [data-bytes]')].map(e => Number(e.dataset.bytes));
  $('demoSaved').textContent = change(demoIn, demoOut);
  renderPresets();
  showSettings();
  refresh();
}
// The language link opens the other page; with images loaded it switches in place so they are not lost.
$('lang').addEventListener('click', e => {
  if (!items.length) return;
  e.preventDefault();
  lang = lang === 'fa' ? 'en' : 'fa';
  say('');
  localize();
});
$('theme').addEventListener('click', () => save('dark', document.documentElement.classList.toggle('dark')));

localize();
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register(new URL('./sw.js', import.meta.url)).catch(console.warn);
}
