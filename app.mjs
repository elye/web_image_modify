import { selectRegion, selectionBounds, toggleRegion } from './selection.mjs';
import { healStroke } from './healing.mjs';
import { makeSticker } from './sticker.mjs';

const $ = id => document.getElementById(id);
const canvas = $('canvas'), ctx = canvas.getContext('2d');
const maskCanvas = document.createElement('canvas'), maskCtx = maskCanvas.getContext('2d', { willReadFrequently: true });
let original = null, filename = 'cutout', tool = 'wand', history = [], redoHistory = [], preview = false, drawing = false, lastPoint = null, renderPending = false, loadId = 0;
let strokeTool = null, healSource = null, healMask = null;
const hints = { brush: 'Paint over areas you want to keep.', erase: 'Paint over areas you want to remove.', heal: 'Paint over small spots to blend them with nearby visible colors.' };
function currentHint() {
  if (tool !== 'wand') return hints[tool];
  return 'Click to toggle similar connected colors without crossing selection boundaries.';
}
let messageTimer;
function message(text) { $('message').textContent = text; $('message').classList.add('visible'); clearTimeout(messageTimer); messageTimer = setTimeout(() => $('message').classList.remove('visible'), 3500); }
function maskData() { return maskCtx.getImageData(0, 0, canvas.width, canvas.height); }
function updateHistoryButtons() { $('undo').disabled = !history.length; $('redo').disabled = !redoHistory.length; }
function snapshot(kind) {
  return { kind, data: kind === 'image' ? new ImageData(new Uint8ClampedArray(original.data), canvas.width, canvas.height) : maskData() };
}
function saveHistory(kind = 'mask') {
  const entry = snapshot(kind);
  history.push(entry); if (history.length > 8) history.shift(); redoHistory = []; updateHistoryButtons();
  return entry;
}
function applySnapshot(entry) {
  if (entry.kind === 'image') original = entry.data;
  else maskCtx.putImageData(entry.data, 0, 0);
}
function finishStroke() { drawing = false; lastPoint = null; strokeTool = null; healSource = null; healMask = null; }
function setTool(next) {
  tool = next;
  document.querySelectorAll('.tool').forEach(button => { const active = button.dataset.tool === tool; button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active)); });
  $('tolerance-control').hidden = tool !== 'wand'; $('size-control').hidden = tool === 'wand';
  if (original) $('hint').textContent = currentHint();
}
function drawSticker(target, pixels, width, height) {
  const radius = Number($('sticker-size').value), color = $('sticker-color').value;
  const rgb = [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16));
  const sticker = makeSticker(pixels, width, height, radius, rgb);
  const shadowPadding = $('sticker-shadow').checked ? 24 : 0;
  target.width = sticker.width + shadowPadding * 2; target.height = sticker.height + shadowPadding * 2;
  const targetCtx = target.getContext('2d');
  const image = new ImageData(sticker.data, sticker.width, sticker.height);
  if (shadowPadding) {
    const layer = document.createElement('canvas');
    layer.width = sticker.width; layer.height = sticker.height;
    layer.getContext('2d').putImageData(image, 0, 0);
    targetCtx.shadowColor = 'rgba(0, 0, 0, 0.4)';
    targetCtx.shadowBlur = 10; targetCtx.shadowOffsetX = 4; targetCtx.shadowOffsetY = 4;
    targetCtx.drawImage(layer, shadowPadding, shadowPadding);
  } else targetCtx.putImageData(image, 0, 0);
  return radius + shadowPadding;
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
  const showSticker = preview && $('sticker').checked && selected;
  const stickerCanvas = $('sticker-preview');
  stickerCanvas.hidden = !showSticker;
  canvas.classList.toggle('sticker-preview-active', Boolean(showSticker));
  $('canvas-wrap').style.maxWidth = '';
  $('canvas-wrap').style.maxHeight = '';
  $('canvas-wrap').style.margin = '';
  if (showSticker) {
    const padding = drawSticker(stickerCanvas, output.data, canvas.width, canvas.height);
    $('canvas-wrap').style.maxWidth = `calc(100% - ${Math.max(48, padding * 2)}px)`;
    $('canvas-wrap').style.maxHeight = 'none';
    $('canvas-wrap').style.margin = `${padding}px 0`;
    stickerCanvas.style.left = `${-padding / canvas.width * 100}%`;
    stickerCanvas.style.top = `${-padding / canvas.height * 100}%`;
    stickerCanvas.style.width = `${stickerCanvas.width / canvas.width * 100}%`;
    stickerCanvas.style.height = `${stickerCanvas.height / canvas.height * 100}%`;
  }
  $('export').disabled = !selected;
  $('clear').disabled = !selected;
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
  if (!file.type.startsWith('image/')) { message('Please choose an image file.'); return; }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image(); image.src = url; await image.decode();
    if (id !== loadId) return;
    if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 12000000) { message('Please use an image smaller than 12 megapixels.'); return; }
    finishStroke();
    canvas.width = maskCanvas.width = image.naturalWidth; canvas.height = maskCanvas.height = image.naturalHeight;
    ctx.drawImage(image, 0, 0); original = ctx.getImageData(0, 0, canvas.width, canvas.height);
    maskCtx.fillStyle = '#fff'; maskCtx.fillRect(0, 0, canvas.width, canvas.height);
    history = []; redoHistory = []; updateHistoryButtons(); preview = $('sticker').checked; $('preview').setAttribute('aria-pressed', String(preview)); $('preview').disabled = false; $('select-all').disabled = false;
    filename = file.name.replace(/\.[^.]+$/, '') || 'cutout';
    $('file-info').textContent = file.name; $('upload-label').textContent = 'Replace image'; $('editor-title').textContent = 'Your image'; $('dimensions').textContent = `${canvas.width} × ${canvas.height} px`;
    $('empty-state').hidden = true; $('canvas-wrap').hidden = false;
    $('hint').textContent = currentHint();
    render();
  } catch { if (id === loadId) message('Could not open this image. Try a different file.'); }
  finally { URL.revokeObjectURL(url); $('file').value = ''; }
}
$('file').addEventListener('change', event => loadFile(event.target.files[0]));
const drop = $('drop-area');
for (const eventName of ['dragenter', 'dragover']) drop.addEventListener(eventName, event => { event.preventDefault(); drop.classList.add('dragging'); });
for (const eventName of ['dragleave', 'drop']) drop.addEventListener(eventName, event => { event.preventDefault(); drop.classList.remove('dragging'); });
drop.addEventListener('drop', event => loadFile(event.dataTransfer.files[0]));
document.querySelectorAll('.tool').forEach(button => button.addEventListener('click', () => setTool(button.dataset.tool)));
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
  const saved = saveHistory(tool === 'heal' ? 'image' : 'mask');
  if (tool === 'wand') {
    const mask = maskData();
    const region = selectRegion(original.data, canvas.width, canvas.height, position.x, position.y, Number($('tolerance').value), mask.data);
    const seedIndex = Math.floor(position.y) * canvas.width + Math.floor(position.x);
    toggleRegion(mask.data, region, seedIndex);
    maskCtx.putImageData(mask, 0, 0); scheduleRender();
  } else {
    drawing = true; lastPoint = position; strokeTool = tool;
    if (strokeTool === 'heal') { healSource = saved.data.data; healMask = maskData().data; }
    canvas.setPointerCapture(event.pointerId); stroke(position, position);
  }
});
canvas.addEventListener('pointermove', event => { if (drawing) { const next = point(event); stroke(lastPoint, next); lastPoint = next; } });
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, finishStroke);
function undo() { if (!history.length) return; finishStroke(); const entry = history.pop(); redoHistory.push(snapshot(entry.kind)); applySnapshot(entry); updateHistoryButtons(); scheduleRender(); }
function redo() { if (!redoHistory.length) return; finishStroke(); const entry = redoHistory.pop(); history.push(snapshot(entry.kind)); applySnapshot(entry); updateHistoryButtons(); scheduleRender(); }
$('undo').addEventListener('click', undo);
$('redo').addEventListener('click', redo);
$('select-all').addEventListener('click', () => { saveHistory(); maskCtx.fillStyle = '#fff'; maskCtx.fillRect(0, 0, canvas.width, canvas.height); scheduleRender(); });
$('clear').addEventListener('click', () => { saveHistory(); maskCtx.clearRect(0, 0, canvas.width, canvas.height); scheduleRender(); });
$('preview').addEventListener('click', () => { preview = !preview; $('preview').setAttribute('aria-pressed', String(preview)); render(); });
$('export').addEventListener('click', () => {
  if (!original) return;
  const mask = maskData().data;
  const result = new ImageData(new Uint8ClampedArray(original.data), canvas.width, canvas.height);
  for (let i = 0; i < mask.length; i += 4) result.data[i + 3] = Math.round(result.data[i + 3] * mask[i + 3] / 255);
  const bounds = selectionBounds(result.data, canvas.width, canvas.height);
  if (!bounds) { message('Select part of the image first.'); return; }
  const full = document.createElement('canvas'); full.width = canvas.width; full.height = canvas.height; full.getContext('2d').putImageData(result, 0, 0);
  const output = document.createElement('canvas'); const box = $('crop').checked ? bounds : { x: 0, y: 0, width: canvas.width, height: canvas.height };
  output.width = box.width; output.height = box.height; output.getContext('2d').drawImage(full, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
  if ($('sticker').checked) {
    const pixels = output.getContext('2d').getImageData(0, 0, box.width, box.height);
    drawSticker(output, pixels.data, box.width, box.height);
  }
  output.toBlob(blob => { if (!blob) { message('Unable to export this image.'); return; } const url = URL.createObjectURL(blob), link = document.createElement('a'); link.href = url; link.download = `${filename}-cutout.png`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 30000); }, 'image/png');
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
