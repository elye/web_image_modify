import { selectRegion, toggleRegion } from './selection.mjs';
import { healStroke } from './healing.mjs';
import { renderStickerPreview } from './sticker-render.mjs';
import { createExportCanvas, downloadPng } from './image-export.mjs';
import { createHistory } from './history.mjs';
import { PersonModelLoadError, selectPerson } from './person-selection.mjs';

const $ = id => document.getElementById(id);
const canvas = $('canvas'), ctx = canvas.getContext('2d');
const maskCanvas = document.createElement('canvas'), maskCtx = maskCanvas.getContext('2d', { willReadFrequently: true });
let original = null, filename = 'cutout', tool = 'wand', preview = false, drawing = false, lastPoint = null, renderPending = false, loadId = 0;
let strokeTool = null, healSource = null, healMask = null;
let editVersion = 0, selectingPerson = false;
let gif = null, gifMode = 'all', gifActions = [], exportingGif = false, gifModule;
function getGifModule() { return gifModule ??= import('./vendor/gif-processing.mjs'); }
const hints = { brush: 'Paint over areas you want to keep.', erase: 'Paint over areas you want to remove.', heal: 'Paint over small spots to blend them with nearby visible colors.' };
function currentHint() {
  if (gif) return 'Magic picker points are reapplied to every GIF frame. Preview shows the first frame.';
  if (tool !== 'wand') return hints[tool];
  return 'Click to toggle similar connected colors without crossing selection boundaries.';
}
let messageTimer;
function message(text) { $('message').textContent = text; $('message').classList.add('visible'); clearTimeout(messageTimer); messageTimer = setTimeout(() => $('message').classList.remove('visible'), 3500); }
function maskData() { return maskCtx.getImageData(0, 0, canvas.width, canvas.height); }
function updateHistoryButtons() { $('undo').disabled = !history.canUndo; $('redo').disabled = !history.canRedo; }
function snapshot(kind) {
  return { kind, data: kind === 'image' ? new ImageData(new Uint8ClampedArray(original.data), canvas.width, canvas.height) : maskData(),
    gifMode, gifActions: gifActions.slice() };
}
function saveHistory(kind = 'mask') {
  const entry = history.save(kind); editVersion++; updateHistoryButtons();
  return entry;
}
function applySnapshot(entry) {
  if (entry.kind === 'image') original = entry.data;
  else maskCtx.putImageData(entry.data, 0, 0);
  gifMode = entry.gifMode; gifActions = entry.gifActions.slice();
}
const history = createHistory(snapshot, applySnapshot);
function finishStroke() { drawing = false; lastPoint = null; strokeTool = null; healSource = null; healMask = null; }
function setTool(next) {
  if (gif && next !== 'wand') return;
  tool = next;
  document.querySelectorAll('.tool[data-tool]').forEach(button => { const active = button.dataset.tool === tool; button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active)); });
  $('tolerance-control').hidden = tool !== 'wand'; $('size-control').hidden = tool === 'wand';
  if (original) $('hint').textContent = currentHint();
}
function stickerOptions() {
  return { radius: Number($('sticker-size').value), color: $('sticker-color').value, shadow: $('sticker-shadow').checked };
}
function render() {
  renderPending = false;
  if (!original) return;
  const mask = maskData().data, output = new ImageData(new Uint8ClampedArray(original.data), canvas.width, canvas.height);
  let selected = 0;
  for (let i = 0; i < mask.length; i += 4) {
    const amount = mask[i + 3] / 255;
    if (amount && original.data[i + 3]) selected++;
    if (preview) output.data[i + 3] = Math.round(original.data[i + 3] * amount);
    else if (!amount) { output.data[i] = Math.round(output.data[i] * .48); output.data[i + 1] = Math.round(output.data[i + 1] * .48); output.data[i + 2] = Math.round(output.data[i + 2] * .48); }
  }
  ctx.putImageData(output, 0, 0);
  const showSticker = !gif && preview && $('sticker').checked && selected;
  renderStickerPreview(canvas, $('sticker-preview'), $('canvas-wrap'), output.data, showSticker ? stickerOptions() : null);
  $('export').disabled = (!gif && !selected) || exportingGif;
  $('clear').disabled = !gif && !selected;
  $('selection-status').textContent = selected ? `${Math.round(selected / (canvas.width * canvas.height) * 100)}% SELECTED` : 'NOTHING SELECTED';
}
function scheduleRender() { if (!renderPending) { renderPending = true; requestAnimationFrame(render); } }
function point(event) { const rect = canvas.getBoundingClientRect(); return { x: Math.max(0, Math.min(canvas.width - 1, (event.clientX - rect.left) * canvas.width / rect.width)), y: Math.max(0, Math.min(canvas.height - 1, (event.clientY - rect.top) * canvas.height / rect.height)) }; }
function stroke(from, to) {
  if (strokeTool === 'heal') {
    healStroke(original.data, healSource, healMask, canvas.width, canvas.height, from, to, Number($('brush-size').value));
    scheduleRender(); return;
  }
  maskCtx.globalCompositeOperation = strokeTool === 'erase' ? 'destination-out' : 'source-over';
  maskCtx.strokeStyle = '#fff'; maskCtx.lineWidth = Number($('brush-size').value); maskCtx.lineCap = 'round'; maskCtx.lineJoin = 'round';
  maskCtx.beginPath(); maskCtx.moveTo(from.x, from.y); maskCtx.lineTo(to.x, to.y); maskCtx.stroke();
  maskCtx.globalCompositeOperation = 'source-over'; scheduleRender();
}
async function loadFile(file) {
  if (!file) return;
  const id = ++loadId;
  const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name);
  if (!file.type.startsWith('image/') && !isGif) { message('Please choose an image file.'); return; }
  const url = URL.createObjectURL(file);
  try {
    let image, animation, firstFrame;
    if (isGif) {
      const codec = await getGifModule();
      animation = codec.readGif(await file.arrayBuffer());
      firstFrame = codec.gifFrames(animation).next().value;
    } else {
      image = new Image(); image.src = url; await image.decode();
    }
    if (id !== loadId) return;
    const width = animation?.width ?? image.naturalWidth, height = animation?.height ?? image.naturalHeight;
    if (!width || !height || width * height > 12000000) { message('Please use an image smaller than 12 megapixels.'); return; }
    finishStroke();
    gif = animation ?? null; gifMode = 'all'; gifActions = [];
    canvas.width = maskCanvas.width = width; canvas.height = maskCanvas.height = height;
    if (gif) original = new ImageData(firstFrame.data, width, height);
    else { ctx.drawImage(image, 0, 0); original = ctx.getImageData(0, 0, width, height); }
    for (const button of document.querySelectorAll('.tool[data-tool]:not([data-tool="wand"])')) button.disabled = !!gif;
    $('sticker').disabled = $('crop').disabled = !!gif;
    $('sticker-control').hidden = !!gif || !$('sticker').checked;
    $('gif-note').hidden = !gif;
    $('export').innerHTML = gif ? '<span>↓</span> Export GIF' : '<span>↓</span> Export PNG';
    if (gif) setTool('wand');
    maskCtx.fillStyle = '#fff'; maskCtx.fillRect(0, 0, canvas.width, canvas.height);
    history.clear(); editVersion++; updateHistoryButtons(); preview = !gif && $('sticker').checked; $('preview').setAttribute('aria-pressed', String(preview)); $('preview').disabled = false; $('select-all').disabled = false; $('select-person').disabled = selectingPerson;
    filename = file.name.replace(/\.[^.]+$/, '') || 'cutout';
    $('file-info').textContent = file.name; $('upload-label').textContent = 'Replace image'; $('editor-title').textContent = gif ? 'GIF first frame' : 'Your image'; $('dimensions').textContent = `${canvas.width} × ${canvas.height} px${gif ? ` · ${gif.frames.length} frames` : ''}`;
    $('empty-state').hidden = true; $('canvas-wrap').hidden = false;
    $('hint').textContent = currentHint();
    render();
  } catch (error) {
    console.error('Image load failed:', error);
    if (id === loadId) message(error.message?.startsWith('GIF is too large') ? error.message : 'Could not open this image. Try a different file.');
  }
  finally { URL.revokeObjectURL(url); $('file').value = ''; }
}
$('file').addEventListener('change', event => loadFile(event.target.files[0]));
const drop = $('drop-area');
for (const eventName of ['dragenter', 'dragover']) drop.addEventListener(eventName, event => { event.preventDefault(); drop.classList.add('dragging'); });
for (const eventName of ['dragleave', 'drop']) drop.addEventListener(eventName, event => { event.preventDefault(); drop.classList.remove('dragging'); });
drop.addEventListener('drop', event => loadFile(event.dataTransfer.files[0]));
document.querySelectorAll('.tool[data-tool]').forEach(button => button.addEventListener('click', () => setTool(button.dataset.tool)));
$('select-person').addEventListener('click', async () => {
  if (!original || selectingPerson) return;
  finishStroke();
  selectingPerson = true;
  const version = editVersion, image = original;
  $('select-person').disabled = true;
  $('person-label').textContent = 'Finding person...';
  try {
    const mask = await selectPerson(image);
    if (version !== editVersion || image !== original) { message('Image changed; select the person again.'); return; }
    if (!mask) { message('No person found. Try the selection brushes instead.'); return; }
    saveHistory();
    maskCtx.putImageData(mask, 0, 0);
    if (gif) { gifMode = 'person'; gifActions = []; }
    preview = true; $('preview').setAttribute('aria-pressed', 'true');
    scheduleRender();
    message(gif ? 'Person will be selected separately in each frame.' : 'Person selected. Use the brushes to refine the edges.');
  } catch (error) {
    console.error('Person selection failed:', error);
    message(error instanceof PersonModelLoadError
      ? 'Could not load the person model. Rebuild the app and refresh the page.'
      : 'Could not select a person. Please try again.');
  } finally {
    selectingPerson = false;
    $('select-person').disabled = !original;
    $('person-label').textContent = 'Select person';
  }
});
$('tolerance').addEventListener('input', event => $('tolerance-value').textContent = event.target.value);
$('brush-size').addEventListener('input', event => $('size-value').textContent = `${event.target.value} px`);
$('sticker').addEventListener('change', event => {
  $('sticker-control').hidden = !event.target.checked;
  if (event.target.checked && original) { preview = true; $('preview').setAttribute('aria-pressed', 'true'); }
  scheduleRender();
});
$('sticker-size').addEventListener('input', event => { $('sticker-size-value').textContent = `${event.target.value} px`; scheduleRender(); });
$('sticker-color').addEventListener('input', scheduleRender);
$('sticker-shadow').addEventListener('change', scheduleRender);
canvas.addEventListener('pointerdown', event => {
  if (!original || drawing || event.button !== 0) return;
  event.preventDefault(); const position = point(event);
  if (gif && !original.data[(Math.floor(position.y) * canvas.width + Math.floor(position.x)) * 4 + 3]) {
    message('Choose a visible pixel in the first frame.'); return;
  }
  const saved = saveHistory(tool === 'heal' ? 'image' : 'mask');
  if (tool === 'wand') {
    const mask = maskData();
    const region = selectRegion(original.data, canvas.width, canvas.height, position.x, position.y, Number($('tolerance').value), mask.data);
    const seedIndex = Math.floor(position.y) * canvas.width + Math.floor(position.x);
    toggleRegion(mask.data, region, seedIndex);
    if (gif) gifActions.push({ x: Math.floor(position.x), y: Math.floor(position.y), tolerance: Number($('tolerance').value) });
    maskCtx.putImageData(mask, 0, 0); scheduleRender();
  } else {
    drawing = true; lastPoint = position; strokeTool = tool;
    if (strokeTool === 'heal') { healSource = saved.data.data; healMask = maskData().data; }
    canvas.setPointerCapture(event.pointerId); stroke(position, position);
  }
});
canvas.addEventListener('pointermove', event => { if (drawing) { const next = point(event); stroke(lastPoint, next); lastPoint = next; } });
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, finishStroke);
function undo() { if (!history.canUndo) return; finishStroke(); history.undo(); editVersion++; updateHistoryButtons(); scheduleRender(); }
function redo() { if (!history.canRedo) return; finishStroke(); history.redo(); editVersion++; updateHistoryButtons(); scheduleRender(); }
$('undo').addEventListener('click', undo);
$('redo').addEventListener('click', redo);
$('select-all').addEventListener('click', () => { saveHistory(); maskCtx.fillStyle = '#fff'; maskCtx.fillRect(0, 0, canvas.width, canvas.height); if (gif) { gifMode = 'all'; gifActions = []; } scheduleRender(); });
$('clear').addEventListener('click', () => { saveHistory(); maskCtx.clearRect(0, 0, canvas.width, canvas.height); if (gif) { gifMode = 'empty'; gifActions = []; } scheduleRender(); });
$('preview').addEventListener('click', () => { preview = !preview; $('preview').setAttribute('aria-pressed', String(preview)); render(); });
$('export').addEventListener('click', async () => {
  if (!original) return;
  if (gif) {
    if (exportingGif) return;
    const animation = gif, version = editVersion, currentLoad = loadId, actions = gifActions.slice(), mode = gifMode, outputName = filename;
    exportingGif = true; $('export').disabled = true;
    try {
      const codec = await getGifModule();
      const result = await codec.encodeGif(animation, {
        mode, actions, selectPerson,
        shouldCancel: () => gif !== animation || editVersion !== version || loadId !== currentLoad,
        onProgress: (frame, total) => { $('export').textContent = `Processing ${frame}/${total}`; }
      });
      const url = URL.createObjectURL(new Blob([result.bytes], { type: 'image/gif' })), link = document.createElement('a');
      link.href = url; link.download = `${outputName}-cutout.gif`; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      if (result.missed) message('Some picker points fell on transparent pixels; check the exported GIF.');
      else message('Animated GIF exported.');
    } catch (error) {
      console.error('GIF export failed:', error);
      message(error.message || 'Could not export this GIF.');
    } finally {
      exportingGif = false;
      $('export').innerHTML = gif ? '<span>↓</span> Export GIF' : '<span>↓</span> Export PNG';
      scheduleRender();
    }
    return;
  }
  const output = createExportCanvas(original, maskData().data, {
    trim: $('crop').checked, sticker: $('sticker').checked ? stickerOptions() : null
  });
  if (!output) { message('Select part of the image first.'); return; }
  downloadPng(output, filename, message);
});
document.addEventListener('keydown', event => {
  if (event.target.isContentEditable || event.target.matches('textarea, input:not([type=range]):not([type=checkbox]):not([type=file])')) return;
  if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    if (event.shiftKey) redo(); else undo();
    return;
  }
  if (event.target.matches('input, select')) return;
  if (event.key === '1') setTool('wand'); else if (event.key === '2') setTool('brush'); else if (event.key === '3') setTool('erase'); else if (event.key === '4') setTool('heal');
});
