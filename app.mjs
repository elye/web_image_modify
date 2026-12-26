import { selectRegion, toggleRegion } from './selection.mjs';
import { healStroke } from './healing.mjs';
import { renderStickerPreview } from './sticker-render.mjs';
import { createExportCanvas, downloadPng } from './image-export.mjs';
import { createHistory } from './history.mjs';
import { PersonModelLoadError, selectPerson } from './person-selection.mjs';
import { drawMaskStroke } from './mask-brush.mjs';
import { gifPlaybackDelay, nextGifPlaybackFrame } from './gif-playback.mjs';
import { GIF_TILE_STRIDE, gifTileColumns, gifTileWindow } from './gif-filmstrip.mjs';

const $ = id => document.getElementById(id);
const canvas = $('canvas'), ctx = canvas.getContext('2d');
const maskCanvas = document.createElement('canvas'), maskCtx = maskCanvas.getContext('2d', { willReadFrequently: true });
let original = null, filename = 'cutout', tool = 'wand', preview = false, drawing = false, lastPoint = null, renderPending = false, loadId = 0;
let strokeTool = null, healSource = null, healMask = null;
let editVersion = 0, selectingPerson = false;
let gif = null, gifMode = 'all', gifActions = [], exportingGif = false, gifModule;
let gifFrame = 0, gifFrameImage = null, gifFrameActions = {}, gifScope = 'all', gifRefreshing = false, gifFrameValid = true, gifRequest = 0, strokeSize = 0;
const GIF_THUMB_WIDTH = 62, GIF_THUMB_HEIGHT = 48;
const GIF_THUMB_CACHE_LIMIT = Math.floor(32 * 1024 * 1024 / (GIF_THUMB_WIDTH * GIF_THUMB_HEIGHT * 4));
let gifTileStart = -1, gifTileEnd = -1, gifTileColumnsCount = 0, gifTileToken = 0, gifTileTimer;
let gifTileJob = null, gifThumbnails = new Map();
let gifPlaybackState = 'stopped', gifPlaybackToken = 0, gifPlaybackTimer, gifPlaybackIndex = 0;
function getGifModule() { return gifModule ??= import('./vendor/gif-processing.mjs'); }
const hints = { brush: 'Paint over areas you want to keep.', erase: 'Paint over areas you want to remove.', heal: 'Paint over small spots to blend them with nearby visible colors.' };
function currentHint() {
  if (gif) return gifScope === 'all'
    ? 'All-frame preview excludes frame-only edits. Picker points apply to every frame.'
    : 'Edit this frame only. Changes are applied after all-frame edits.';
  if (tool !== 'wand') return hints[tool];
  return 'Click to toggle similar connected colors without crossing selection boundaries.';
}
let messageTimer;
function message(text) { $('message').textContent = text; $('message').classList.add('visible'); clearTimeout(messageTimer); messageTimer = setTimeout(() => $('message').classList.remove('visible'), 3500); }
function maskData() { return maskCtx.getImageData(0, 0, canvas.width, canvas.height); }
function updateHistoryButtons() { const busy = gifRefreshing || (!!gif && (selectingPerson || gifPlaybackState !== 'stopped')); $('undo').disabled = busy || !history.canUndo; $('redo').disabled = busy || !history.canRedo; }
function snapshot(kind) {
  if (gif) return { kind, gifMode, gifActions, gifFrameActions };
  return { kind, data: kind === 'image' ? new ImageData(new Uint8ClampedArray(original.data), canvas.width, canvas.height) : maskData(),
    gifMode, gifActions: gifActions.slice() };
}
function saveHistory(kind = 'mask') {
  const entry = history.save(kind); editVersion++; updateHistoryButtons();
  if (gif) {
    const frame = gifScope === 'frame' ? gifFrame : null;
    invalidateGifThumbnails(frame); queueGifThumbnails(frame ?? 0);
  }
  return entry;
}
function applySnapshot(entry) {
  if (gif) {
    gifMode = entry.gifMode; gifActions = entry.gifActions; gifFrameActions = entry.gifFrameActions;
    return;
  }
  if (entry.kind === 'image') original = entry.data;
  else maskCtx.putImageData(entry.data, 0, 0);
  gifMode = entry.gifMode; gifActions = entry.gifActions.slice();
}
const history = createHistory(snapshot, applySnapshot);
function finishStroke() {
  const wasDrawing = drawing;
  drawing = false; lastPoint = null; strokeTool = null; healSource = null; healMask = null;
  if (gif && wasDrawing) queueGifThumbnails();
}
function setTool(next) {
  if (gif && (!gifFrameValid || gifPlaybackState !== 'stopped' || next === 'heal' || (gifScope === 'all' && next !== 'wand'))) return;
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
  if (!original || gifPlaybackState === 'playing') return;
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
  const busy = gifRefreshing || (!!gif && (selectingPerson || !gifFrameValid || gifPlaybackState !== 'stopped'));
  $('export').disabled = (!gif && !selected) || exportingGif || busy;
  $('clear').disabled = busy || (!gif && !selected);
  $('selection-status').textContent = selected ? `${Math.round(selected / (canvas.width * canvas.height) * 100)}% SELECTED` : 'NOTHING SELECTED';
}
function scheduleRender() { if (!renderPending) { renderPending = true; requestAnimationFrame(render); } }
function point(event) { const rect = canvas.getBoundingClientRect(); return { x: Math.max(0, Math.min(canvas.width - 1, (event.clientX - rect.left) * canvas.width / rect.width)), y: Math.max(0, Math.min(canvas.height - 1, (event.clientY - rect.top) * canvas.height / rect.height)) }; }
function stroke(from, to) {
  if (strokeTool === 'heal') {
    healStroke(original.data, healSource, healMask, canvas.width, canvas.height, from, to, Number($('brush-size').value));
    scheduleRender(); return;
  }
  drawMaskStroke(maskCtx, strokeTool, gif ? strokeSize : Number($('brush-size').value), from, to);
  scheduleRender();
}
function addFrameAction(action) {
  gifFrameActions = { ...gifFrameActions, [gifFrame]: [...(gifFrameActions[gifFrame] || []), action] };
}
function updateGifControls() {
  const busy = gifRefreshing || selectingPerson || gifPlaybackState !== 'stopped';
  const editingDisabled = busy || !gifFrameValid;
  $('gif-controls').hidden = !gif;
  if (!gif) $('gif-filmstrip').hidden = true;
  if (!gif) return;
  $('gif-frame').value = String((gifPlaybackState === 'playing' ? gifPlaybackIndex : gifFrame) + 1);
  $('gif-frame').max = String(gif.frames.length);
  $('gif-frame-total').textContent = `of ${gif.frames.length}`;
  $('gif-scope').value = gifScope;
  $('gif-frame').disabled = $('gif-scope').disabled = busy;
  $('gif-previous').disabled = busy || gifFrame === 0;
  $('gif-next').disabled = busy || gifFrame === gif.frames.length - 1;
  $('gif-play').disabled = gifRefreshing || selectingPerson || exportingGif || !gifFrameValid;
  $('gif-play').textContent = gifPlaybackState === 'playing' ? 'Pause' : gifPlaybackState === 'preparing' ? 'Cancel' : 'Play';
  $('gif-play').setAttribute('aria-pressed', String(gifPlaybackState === 'playing'));
  $('gif-tiles').querySelectorAll('button').forEach(button => { button.disabled = gifRefreshing || selectingPerson; });
  $('select-person').disabled = editingDisabled || gifScope !== 'all';
  $('select-all').disabled = $('preview').disabled = editingDisabled;
  $('preview').setAttribute('aria-pressed', String(preview || gifPlaybackState === 'playing'));
  $('clear').disabled = editingDisabled;
  document.querySelectorAll('.tool[data-tool]').forEach(button => {
    button.disabled = editingDisabled || button.dataset.tool === 'heal' || (gifScope === 'all' && button.dataset.tool !== 'wand');
  });
  $('export').disabled = editingDisabled || exportingGif;
  updateHistoryButtons();
}
function updateGifTileSelection() {
  const selected = gifPlaybackState === 'playing' ? gifPlaybackIndex : gifFrame;
  $('gif-tiles-track').querySelectorAll('button').forEach(button => {
    if (Number(button.dataset.frame) === selected) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  });
}
function drawGifThumbnail(button, index) {
  const thumb = button.querySelector('canvas'), context = thumb.getContext('2d'), cached = gifThumbnails.get(index);
  context.clearRect(0, 0, thumb.width, thumb.height);
  if (cached) context.putImageData(cached.image, 0, 0);
  const text = cached?.unresolved ? `Frame ${index + 1}: no person detected` : `Frame ${index + 1}`;
  button.title = text;
  button.setAttribute('aria-label', `Go to ${text.toLowerCase()}`);
}
function invalidateGifThumbnails(index = null) {
  if (index === null) gifThumbnails.clear();
  else gifThumbnails.delete(index);
  $('gif-tiles-track').querySelectorAll('button').forEach(button => {
    const frame = Number(button.dataset.frame);
    if (index === null || frame === index) drawGifThumbnail(button, frame);
  });
}
function revealGifTile(index) {
  if (!gif || $('gif-filmstrip').hidden) return;
  const tiles = $('gif-tiles'), columns = gifTileColumns(tiles.clientWidth);
  const top = Math.floor(index / columns) * GIF_TILE_STRIDE, bottom = top + GIF_TILE_STRIDE;
  if (top < tiles.scrollTop) tiles.scrollTop = top;
  else if (bottom > tiles.scrollTop + tiles.clientHeight) tiles.scrollTop = bottom - tiles.clientHeight;
  renderGifTileWindow();
}
function renderGifTileWindow() {
  if (!gif || $('gif-filmstrip').hidden) return;
  const tiles = $('gif-tiles'), track = $('gif-tiles-track');
  const columns = gifTileColumns(tiles.clientWidth);
  track.style.height = `${Math.ceil(gif.frames.length / columns) * GIF_TILE_STRIDE}px`;
  const { start, end } = gifTileWindow(gif.frames.length, tiles.scrollTop, tiles.clientHeight, columns);
  if (start === gifTileStart && end === gifTileEnd && columns === gifTileColumnsCount) { updateGifTileSelection(); return; }
  gifTileStart = start; gifTileEnd = end; gifTileColumnsCount = columns;
  track.replaceChildren();
  for (let index = start; index < end; index++) {
    const button = document.createElement('button'), thumbnail = document.createElement('canvas'), label = document.createElement('span');
    button.type = 'button'; button.className = 'gif-tile'; button.dataset.frame = String(index);
    button.style.left = `${index % columns * GIF_TILE_STRIDE}px`;
    button.style.top = `${Math.floor(index / columns) * GIF_TILE_STRIDE}px`;
    button.disabled = gifRefreshing || selectingPerson;
    thumbnail.width = GIF_THUMB_WIDTH; thumbnail.height = GIF_THUMB_HEIGHT; thumbnail.setAttribute('aria-hidden', 'true');
    label.textContent = String(index + 1);
    button.append(thumbnail, label);
    drawGifThumbnail(button, index);
    button.addEventListener('click', () => {
      if (gifPlaybackState !== 'stopped') stopGifPlayback(false);
      showGifFrame(index, 'frame');
    });
    button.addEventListener('keydown', event => {
      const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -gifTileColumnsCount, ArrowDown: gifTileColumnsCount };
      if (!(event.key in offsets)) return;
      event.preventDefault();
      const target = Math.max(0, Math.min(gif.frames.length - 1, index + offsets[event.key]));
      revealGifTile(target);
      track.querySelector(`button[data-frame="${target}"]`)?.focus();
    });
    track.append(button);
  }
  updateGifTileSelection();
  ensureGifThumbnails();
}
function ensureGifThumbnails() {
  if (!gif || gifPlaybackState !== 'stopped') return;
  let missing = gifTileStart;
  while (missing < gifTileEnd && gifThumbnails.has(missing)) missing++;
  if (missing >= gifTileEnd) return;
  if (!gifTileJob || missing < gifTileJob.start || missing >= gifTileJob.end ||
      missing > gifTileJob.progress + gifTileColumnsCount * 3) queueGifThumbnails(missing);
}
function queueGifThumbnails(start = 0) {
  gifTileToken++; clearTimeout(gifTileTimer); gifTileJob = null;
  if (!gif) return;
  if (gifPlaybackState !== 'stopped') { $('gif-tiles-status').textContent = 'Previews paused during playback'; return; }
  if (gifThumbnails.size === gif.frames.length) {
    $('gif-tiles-status').textContent = [...gifThumbnails.values()].some(entry => entry.unresolved) ? 'Some frames need person selection.' : '';
    return;
  }
  const job = { start, end: Math.min(gif.frames.length, start + GIF_THUMB_CACHE_LIMIT), progress: start };
  gifTileJob = job;
  $('gif-tiles-status').textContent = 'Preparing previews...';
  gifTileTimer = setTimeout(() => {
    if (drawing) { queueGifThumbnails(start); return; }
    updateGifThumbnails(gifTileToken, job);
  }, 250);
}
async function updateGifThumbnails(token, job) {
  const animation = gif, version = editVersion, currentLoad = loadId;
  const current = () => token === gifTileToken && gif === animation && version === editVersion &&
    currentLoad === loadId && gifPlaybackState === 'stopped';
  try {
    const codec = await getGifModule();
    const source = document.createElement('canvas'); source.width = animation.width; source.height = animation.height;
    const sourceCtx = source.getContext('2d'), thumb = document.createElement('canvas');
    thumb.width = GIF_THUMB_WIDTH; thumb.height = GIF_THUMB_HEIGHT;
    const thumbCtx = thumb.getContext('2d', { willReadFrequently: true });
    let index = 0;
    for (const frame of codec.gifFrames(animation)) {
      if (!current()) return;
      if (index >= job.end) break;
      if (index >= job.start && !gifThumbnails.has(index)) {
        const edits = gifFrameActions[index] || [];
        const selection = await codec.createGifMask(frame, { mode: gifMode, actions: gifActions, frameActions: edits, selectPerson });
        if (!current()) return;
        const unresolved = codec.unresolvedGifPerson(frame, selection, edits);
        codec.applyGifMask(frame.data, selection.mask);
        sourceCtx.putImageData(new ImageData(frame.data, frame.width, frame.height), 0, 0);
        const scale = Math.min(thumb.width / frame.width, thumb.height / frame.height);
        const width = frame.width * scale, height = frame.height * scale;
        thumbCtx.clearRect(0, 0, thumb.width, thumb.height);
        thumbCtx.drawImage(source, (thumb.width - width) / 2, (thumb.height - height) / 2, width, height);
        gifThumbnails.set(index, { image: thumbCtx.getImageData(0, 0, thumb.width, thumb.height), unresolved });
        if (gifThumbnails.size > GIF_THUMB_CACHE_LIMIT) {
          for (const key of gifThumbnails.keys()) {
            if ($('gif-filmstrip').hidden || key < gifTileStart || key >= gifTileEnd) {
              gifThumbnails.delete(key); break;
            }
          }
        }
        const button = $('gif-tiles-track').querySelector(`button[data-frame="${index}"]`);
        if (button) drawGifThumbnail(button, index);
      }
      index++;
      job.progress = Math.max(job.start, index);
      if (index % 5 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
    if (current()) {
      gifTileJob = null;
      if (job.start && animation.frames.length <= GIF_THUMB_CACHE_LIMIT && gifThumbnails.size < animation.frames.length) {
        queueGifThumbnails(); return;
      }
      $('gif-tiles-status').textContent = [...gifThumbnails.values()].some(entry => entry.unresolved) ? 'Some frames need person selection.' : '';
      if (!$('gif-filmstrip').hidden) ensureGifThumbnails();
    }
  } catch (error) {
    console.error('GIF frame previews failed:', error);
    if (current()) { gifTileJob = null; $('gif-tiles-status').textContent = 'Could not load frame previews.'; }
  }
}
function stopGifPlayback(navigate = true) {
  if (gifPlaybackState === 'stopped') return;
  const wasPlaying = gifPlaybackState === 'playing', index = gifPlaybackIndex;
  gifPlaybackToken++; clearTimeout(gifPlaybackTimer);
  gifPlaybackState = 'stopped';
  updateGifControls(); updateGifTileSelection(); queueGifThumbnails();
  if (navigate && wasPlaying) showGifFrame(index, gifScope);
  else { $('hint').textContent = currentHint(); render(); }
}
async function startGifPlayback() {
  if (!gif || gifRefreshing || selectingPerson || exportingGif || !gifFrameValid) return;
  if (gifPlaybackState !== 'stopped') { stopGifPlayback(); return; }
  finishStroke();
  const animation = gif, version = editVersion, currentLoad = loadId, token = ++gifPlaybackToken;
  const current = () => token === gifPlaybackToken && gif === animation && version === editVersion && currentLoad === loadId;
  gifPlaybackState = 'preparing';
  gifPlaybackIndex = animation.repeat !== 0 && gifFrame === animation.frames.length - 1 ? 0 : gifFrame;
  gifTileToken++; clearTimeout(gifTileTimer); gifTileJob = null;
  $('gif-tiles-status').textContent = 'Preparing playback...'; updateGifControls();
  try {
    const codec = await getGifModule(), frames = [];
    let missing = false;
    for (const frame of codec.gifFrames(animation)) {
      if (!current()) return;
      const edits = gifFrameActions[frames.length] || [];
      const selection = await codec.createGifMask(frame, { mode: gifMode, actions: gifActions, frameActions: edits, selectPerson });
      if (!current()) return;
      missing ||= codec.unresolvedGifPerson(frame, selection, edits);
      codec.applyGifMask(frame.data, selection.mask);
      frames.push({ image: new ImageData(frame.data, frame.width, frame.height), delay: frame.delay });
      if (frames.length === 1 || frames.length % 10 === 0 || frames.length === animation.frames.length) {
        $('gif-tiles-status').textContent = `Preparing playback ${frames.length}/${animation.frames.length}...`;
      }
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    if (!current()) return;
    if (missing) message('Some frames need person selection before export.');
    gifPlaybackState = 'playing'; $('gif-tiles-status').textContent = ''; updateGifControls();
    let repeats = 0;
    function playFrame() {
      if (!current()) return;
      const frame = frames[gifPlaybackIndex];
      ctx.putImageData(frame.image, 0, 0);
      $('gif-frame').value = String(gifPlaybackIndex + 1);
      $('hint').textContent = 'Playing GIF. Pause or select a frame to edit.';
      $('selection-status').textContent = `FRAME ${gifPlaybackIndex + 1} / ${frames.length}`;
      updateGifTileSelection();
      const delay = gifPlaybackDelay(frame.delay);
      gifPlaybackTimer = setTimeout(() => {
        const next = nextGifPlaybackFrame(gifPlaybackIndex, frames.length, repeats, animation.repeat);
        if (!next) { stopGifPlayback(); return; }
        gifPlaybackIndex = next.index; repeats = next.repeats;
        playFrame();
      }, delay);
    }
    playFrame();
  } catch (error) {
    console.error('GIF playback failed:', error);
    if (current()) { stopGifPlayback(false); message(error.message || 'Could not play this GIF.'); }
  }
}
async function showGifFrame(index, scope = gifScope) {
  if (!gif || gifRefreshing || selectingPerson || gifPlaybackState !== 'stopped') return;
  finishStroke();
  const animation = gif, request = ++gifRequest, version = editVersion, currentLoad = loadId;
  gifRefreshing = true; gifFrameValid = false; updateGifControls();
  $('hint').textContent = `Loading frame ${index + 1}...`;
  try {
    const codec = await getGifModule();
    let frame = index === gifFrame ? gifFrameImage : null;
    if (!frame) {
      let n = 0;
      for (const candidate of codec.gifFrames(animation)) {
        if (request !== gifRequest || loadId !== currentLoad) return;
        if (n++ === index) { frame = candidate; break; }
        if (n % 10 === 0) await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
    if (!frame) throw new Error('Could not find this GIF frame.');
    const selection = await codec.createGifMask(frame, {
      mode: gifMode, actions: gifActions, frameActions: scope === 'frame' ? gifFrameActions[index] || [] : [], selectPerson
    });
    if (request !== gifRequest || gif !== animation || loadId !== currentLoad || version !== editVersion) return;
    gifFrame = index; gifFrameImage = frame; gifScope = scope;
    gifFrameValid = true;
    original = new ImageData(frame.data, frame.width, frame.height);
    maskCtx.putImageData(new ImageData(selection.mask, frame.width, frame.height), 0, 0);
    if (gifScope === 'all' && tool !== 'wand') setTool('wand');
    $('hint').textContent = currentHint();
    if (selection.personMissing) message(`No person found in frame ${index + 1}. Use frame-only tools to select what to keep.`);
    revealGifTile(index); updateGifTileSelection();
    render();
  } catch (error) {
    console.error('GIF frame loading failed:', error);
    if (request === gifRequest && loadId === currentLoad) message(error.message || 'Could not load this GIF frame.');
  } finally {
    if (request === gifRequest) {
      gifRefreshing = false; updateGifControls();
      $('hint').textContent = gifFrameValid ? currentHint() : 'Could not load the frame. Choose a frame to retry.';
    }
  }
}
async function loadFile(file) {
  if (!file) return;
  const id = ++loadId;
  if (gifPlaybackState !== 'stopped') stopGifPlayback(false);
  if (gif) queueGifThumbnails();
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
    gifRequest++; gifRefreshing = false; gifFrameValid = true;
    gifTileToken++; clearTimeout(gifTileTimer); gifTileJob = null; gifThumbnails.clear();
    gifTileStart = gifTileEnd = -1; gifTileColumnsCount = 0; $('gif-tiles-track').replaceChildren(); $('gif-tiles').scrollTop = 0;
    $('gif-filmstrip').hidden = true; $('gif-toggle-frames').textContent = 'Show frames';
    $('gif-toggle-frames').setAttribute('aria-expanded', 'false');
    gif = animation ?? null; gifMode = 'all'; gifActions = [];
    $('gif-tiles-track').style.height = '0px';
    gifFrame = 0; gifFrameImage = firstFrame ?? null; gifFrameActions = {}; gifScope = 'all';
    canvas.width = maskCanvas.width = width; canvas.height = maskCanvas.height = height;
    if (gif) original = new ImageData(firstFrame.data, width, height);
    else { ctx.drawImage(image, 0, 0); original = ctx.getImageData(0, 0, width, height); }
    for (const button of document.querySelectorAll('.tool[data-tool]')) button.disabled = !!gif && button.dataset.tool !== 'wand';
    $('sticker').disabled = $('crop').disabled = !!gif;
    $('sticker-control').hidden = !!gif || !$('sticker').checked;
    $('gif-note').hidden = !gif;
    $('export').innerHTML = gif ? '<span>↓</span> Export GIF' : '<span>↓</span> Export PNG';
    if (gif) setTool('wand');
    maskCtx.fillStyle = '#fff'; maskCtx.fillRect(0, 0, canvas.width, canvas.height);
    history.clear(); editVersion++; updateHistoryButtons(); preview = !gif && $('sticker').checked; $('preview').setAttribute('aria-pressed', String(preview)); $('preview').disabled = false; $('select-all').disabled = false; $('select-person').disabled = selectingPerson;
    filename = file.name.replace(/\.[^.]+$/, '') || 'cutout';
    $('file-info').textContent = file.name; $('upload-label').textContent = 'Replace image'; $('editor-title').textContent = gif ? 'Your GIF' : 'Your image'; $('dimensions').textContent = `${canvas.width} × ${canvas.height} px${gif ? ` · ${gif.frames.length} frames` : ''}`;
    $('empty-state').hidden = true; $('canvas-wrap').hidden = false;
    $('hint').textContent = currentHint(); updateGifControls();
    render();
    if (gif) queueGifThumbnails();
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
$('gif-play').addEventListener('click', startGifPlayback);
$('gif-toggle-frames').addEventListener('click', () => {
  const show = $('gif-filmstrip').hidden;
  $('gif-filmstrip').hidden = !show;
  $('gif-toggle-frames').textContent = show ? 'Hide frames' : 'Show frames';
  $('gif-toggle-frames').setAttribute('aria-expanded', String(show));
  if (show) revealGifTile(gifPlaybackState === 'playing' ? gifPlaybackIndex : gifFrame);
  else gifTileStart = gifTileEnd = -1;
});
$('gif-tiles').addEventListener('scroll', renderGifTileWindow);
new ResizeObserver(renderGifTileWindow).observe($('gif-tiles'));
$('gif-previous').addEventListener('click', () => showGifFrame(gifFrame - 1, 'frame'));
$('gif-next').addEventListener('click', () => showGifFrame(gifFrame + 1, 'frame'));
$('gif-frame').addEventListener('change', event => {
  const number = Number(event.target.value);
  if (!Number.isInteger(number) || number < 1 || number > gif.frames.length) {
    message(`Choose a frame from 1 to ${gif.frames.length}.`); event.target.value = String(gifFrame + 1); return;
  }
  showGifFrame(number - 1, 'frame');
});
$('gif-frame').addEventListener('keydown', event => {
  if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
});
$('gif-scope').addEventListener('change', event => showGifFrame(gifFrame, event.target.value));
$('select-person').addEventListener('click', async () => {
  if (!original || selectingPerson || gifRefreshing || (gif && (gifScope !== 'all' || gifPlaybackState !== 'stopped'))) return;
  finishStroke();
  selectingPerson = true;
  const version = editVersion, image = original;
  $('select-person').disabled = true;
  if (gif) updateGifControls();
  $('person-label').textContent = 'Finding person...';
  try {
    const mask = await selectPerson(image);
    if (version !== editVersion || image !== original) { message('Image changed; select the person again.'); return; }
    if (!mask) { message(gif ? 'No person found. Switch to frame-only editing to use the brushes.' : 'No person found. Try the selection brushes instead.'); return; }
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
    if (gif) updateGifControls(); else $('select-person').disabled = !original;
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
  if (!original || drawing || gifRefreshing || (gif && (selectingPerson || !gifFrameValid || gifPlaybackState !== 'stopped')) || event.button !== 0) return;
  event.preventDefault(); const position = point(event);
  if (gif && tool === 'wand' && !original.data[(Math.floor(position.y) * canvas.width + Math.floor(position.x)) * 4 + 3]) {
    message('Choose a visible pixel in this frame.'); return;
  }
  const saved = saveHistory(tool === 'heal' ? 'image' : 'mask');
  if (tool === 'wand') {
    const mask = maskData();
    const region = selectRegion(original.data, canvas.width, canvas.height, position.x, position.y, Number($('tolerance').value), mask.data);
    const seedIndex = Math.floor(position.y) * canvas.width + Math.floor(position.x);
    const selected = !mask.data[seedIndex * 4 + 3];
    toggleRegion(mask.data, region, seedIndex);
    if (gif) {
      const action = { x: Math.floor(position.x), y: Math.floor(position.y), tolerance: Number($('tolerance').value) };
      if (gifScope === 'frame') addFrameAction({ type: 'wand', ...action, selected });
      else gifActions = [...gifActions, action];
    }
    maskCtx.putImageData(mask, 0, 0); scheduleRender();
  } else {
    drawing = true; lastPoint = position; strokeTool = tool;
    if (gif) { strokeSize = Number($('brush-size').value); addFrameAction({ type: 'stroke', tool, size: strokeSize, points: [position] }); }
    if (strokeTool === 'heal') { healSource = saved.data.data; healMask = maskData().data; }
    canvas.setPointerCapture(event.pointerId); stroke(position, position);
  }
});
canvas.addEventListener('pointermove', event => {
  if (drawing) {
    const next = point(event);
    if (gif) {
      const actions = gifFrameActions[gifFrame], action = actions[actions.length - 1];
      gifFrameActions = { ...gifFrameActions, [gifFrame]: [...actions.slice(0, -1), { ...action, points: [...action.points, next] }] };
    }
    stroke(lastPoint, next); lastPoint = next;
  }
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, finishStroke);
function undo() { if (gifRefreshing || (gif && (selectingPerson || gifPlaybackState !== 'stopped')) || !history.canUndo) return; finishStroke(); history.undo(); editVersion++; updateHistoryButtons(); if (gif) { invalidateGifThumbnails(); queueGifThumbnails(); showGifFrame(gifFrame); } else scheduleRender(); }
function redo() { if (gifRefreshing || (gif && (selectingPerson || gifPlaybackState !== 'stopped')) || !history.canRedo) return; finishStroke(); history.redo(); editVersion++; updateHistoryButtons(); if (gif) { invalidateGifThumbnails(); queueGifThumbnails(); showGifFrame(gifFrame); } else scheduleRender(); }
$('undo').addEventListener('click', undo);
$('redo').addEventListener('click', redo);
$('select-all').addEventListener('click', () => {
  saveHistory(); maskCtx.fillStyle = '#fff'; maskCtx.fillRect(0, 0, canvas.width, canvas.height);
  if (gif) { if (gifScope === 'frame') addFrameAction({ type: 'fill', selected: true }); else { gifMode = 'all'; gifActions = []; } }
  scheduleRender();
});
$('clear').addEventListener('click', () => {
  saveHistory(); maskCtx.clearRect(0, 0, canvas.width, canvas.height);
  if (gif) { if (gifScope === 'frame') addFrameAction({ type: 'fill', selected: false }); else { gifMode = 'empty'; gifActions = []; } }
  scheduleRender();
});
$('preview').addEventListener('click', () => { preview = !preview; $('preview').setAttribute('aria-pressed', String(preview)); render(); });
$('export').addEventListener('click', async () => {
  if (!original) return;
  if (gif) {
    if (exportingGif) return;
    const animation = gif, version = editVersion, currentLoad = loadId, actions = gifActions, frameActions = gifFrameActions, mode = gifMode, outputName = filename;
    exportingGif = true; $('export').disabled = true; updateGifControls();
    try {
      const codec = await getGifModule();
      const result = await codec.encodeGif(animation, {
        mode, actions, frameActions, selectPerson,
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
      if (gif) updateGifControls();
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
  if (gifRefreshing || gifPlaybackState !== 'stopped') return;
  if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    if (event.shiftKey) redo(); else undo();
    return;
  }
  if (event.target.matches('input, select')) return;
  if (event.key === '1') setTool('wand'); else if (event.key === '2') setTool('brush'); else if (event.key === '3') setTool('erase'); else if (event.key === '4') setTool('heal');
});
