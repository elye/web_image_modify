import gifuct from 'gifuct-js';
import gifenc from 'gifenc';
import { selectRegion, toggleRegion } from './selection.mjs';
import { drawMaskStroke } from './mask-brush.mjs';

const { parseGIF, decompressFrame } = gifuct;
const { GIFEncoder, quantize, applyPalette } = gifenc;
const MAX_FRAME_PIXELS = 40000000;

export function readGif(buffer) {
  const parsed = parseGIF(buffer);
  const { width, height, backgroundColorIndex } = parsed.lsd;
  const frames = parsed.frames.filter(frame => frame.image);
  if (parsed.header.signature !== 'GIF' || !width || !height || !frames.length) throw new Error('Invalid GIF.');
  if (width * height > 12000000 || width * height * frames.length > MAX_FRAME_PIXELS) {
    throw new Error('GIF is too large. Use an animation with fewer or smaller frames.');
  }
  for (const { image } of frames) {
    const { left, top, width: w, height: h } = image.descriptor;
    if (!w || !h || left + w > width || top + h > height) throw new Error('Invalid GIF frame dimensions.');
  }
  const extension = parsed.frames.find(frame => ['NETSCAPE2.0', 'ANIMEXTS1.0'].includes(frame.application?.id))?.application;
  const repeat = extension?.blocks?.length >= 3 && extension.blocks[0] === 1
    ? extension.blocks[1] | (extension.blocks[2] << 8) : -1;
  return { width, height, frames, colorTable: parsed.gct, backgroundColorIndex, repeat };
}

function fillRect(pixels, width, rect, color) {
  for (let y = rect.top; y < rect.top + rect.height; y++) {
    for (let x = rect.left; x < rect.left + rect.width; x++) pixels.set(color, (y * width + x) * 4);
  }
}

export function* gifFrames(gif) {
  const { width, height, colorTable, backgroundColorIndex } = gif;
  const pixels = new Uint8ClampedArray(width * height * 4);
  const background = colorTable?.[backgroundColorIndex] || [0, 0, 0];
  const rect = { left: 0, top: 0, width, height };
  const firstTransparent = gif.frames[0].gce?.extras.transparentColorGiven;
  if (!firstTransparent && colorTable) fillRect(pixels, width, rect, [...background, 255]);
  for (const source of gif.frames) {
    const frame = decompressFrame(source, colorTable, true);
    const previous = frame.disposalType === 3 ? pixels.slice() : null;
    const { dims, patch } = frame;
    for (let y = 0; y < dims.height; y++) {
      for (let x = 0; x < dims.width; x++) {
        const from = (y * dims.width + x) * 4;
        if (patch[from + 3]) pixels.set(patch.subarray(from, from + 4), ((y + dims.top) * width + x + dims.left) * 4);
      }
    }
    yield { data: pixels.slice(), width, height, delay: (source.gce?.delay ?? 0) * 10 };
    if (frame.disposalType === 2) {
      const color = frame.transparentIndex !== undefined || !colorTable ? [0, 0, 0, 0] : [...background, 255];
      fillRect(pixels, width, dims, color);
    } else if (previous) pixels.set(previous);
  }
}

export function applyGifSelections(pixels, width, height, mask, actions) {
  let missed = 0;
  for (const { x, y, tolerance } of actions) {
    const index = y * width + x;
    if (!pixels[index * 4 + 3]) { missed++; continue; }
    const region = selectRegion(pixels, width, height, x, y, tolerance, mask);
    toggleRegion(mask, region, index);
  }
  return missed;
}

export async function createGifMask(frame, { mode, actions, frameActions = [], selectPerson }) {
  const { data, width, height } = frame;
  let mask, personMissing = false;
  if (mode === 'person') {
    const result = await selectPerson(new ImageData(data, width, height));
    personMissing = !result;
    mask = result ? new Uint8ClampedArray(result.data) : new Uint8ClampedArray(data.length);
  } else {
    mask = new Uint8ClampedArray(data.length);
    if (mode !== 'empty') for (let i = 3; i < mask.length; i += 4) mask[i] = 255;
  }
  const missed = applyGifSelections(data, width, height, mask, actions);
  let canvas, ctx;
  for (const action of frameActions) {
    if (action.type === 'wand') {
      const selected = !!mask[(action.y * width + action.x) * 4 + 3];
      if (action.selected !== selected) {
        applyGifSelections(data, width, height, mask, [action]);
      }
    } else if (action.type === 'fill') {
      for (let i = 3; i < mask.length; i += 4) mask[i] = action.selected ? 255 : 0;
    } else if (action.type === 'stroke') {
      if (!canvas) {
        canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
        ctx = canvas.getContext('2d', { willReadFrequently: true });
      }
      ctx.putImageData(new ImageData(mask, width, height), 0, 0);
      let previous = action.points[0];
      for (const point of action.points) {
        drawMaskStroke(ctx, action.tool, action.size, previous, point);
        previous = point;
      }
      mask = ctx.getImageData(0, 0, width, height).data;
    }
  }
  return { mask, missed, personMissing };
}

export function applyGifMask(pixels, mask) {
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = pixels[i] * mask[i] / 255 >= 128 ? 255 : 0;
}

export function unresolvedGifPerson(frame, selection, edits) {
  return selection.personMissing && (!edits.length ||
    !selection.mask.some((alpha, i) => i % 4 === 3 && alpha * frame.data[i] / 255 >= 128));
}

export async function encodeGif(gif, { mode, actions, frameActions = {}, selectPerson, onProgress, shouldCancel }) {
  const encoder = GIFEncoder();
  let missed = 0, number = 0;
  for (const frame of gifFrames(gif)) {
    if (shouldCancel()) throw new Error('Image changed; export the GIF again.');
    number++;
    onProgress(number, gif.frames.length);
    await new Promise(resolve => setTimeout(resolve, 0));
    const edits = frameActions[number - 1] || [];
    const selection = await createGifMask(frame, { mode, actions, frameActions: edits, selectPerson });
    const { mask } = selection;
    if (unresolvedGifPerson(frame, selection, edits)) {
      throw new Error(`No person found in frame ${number}. Refine this frame before exporting.`);
    }
    missed += selection.missed;
    applyGifMask(frame.data, mask);
    const palette = quantize(frame.data, 255);
    if (!palette.length) palette.push([0, 0, 0]);
    const indices = applyPalette(frame.data, palette);
    for (let i = 0; i < indices.length; i++) indices[i] = frame.data[i * 4 + 3] ? indices[i] + 1 : 0;
    encoder.writeFrame(indices, frame.width, frame.height, {
      palette: [[0, 0, 0], ...palette], transparent: true, transparentIndex: 0,
      dispose: 2, delay: frame.delay, repeat: gif.repeat
    });
  }
  if (shouldCancel()) throw new Error('Image changed; export the GIF again.');
  encoder.finish();
  return { bytes: encoder.bytes(), missed };
}
