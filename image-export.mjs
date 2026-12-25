import { selectionBounds } from './selection.mjs';
import { drawSticker } from './sticker-render.mjs';

export function createExportCanvas(original, mask, { trim, sticker }) {
  const { width, height } = original;
  const result = new ImageData(new Uint8ClampedArray(original.data), width, height);
  for (let i = 0; i < mask.length; i += 4) result.data[i + 3] = Math.round(result.data[i + 3] * mask[i + 3] / 255);
  const bounds = selectionBounds(result.data, width, height);
  if (!bounds) return null;

  const full = document.createElement('canvas');
  full.width = width; full.height = height;
  full.getContext('2d').putImageData(result, 0, 0);
  const box = trim ? bounds : { x: 0, y: 0, width, height };
  const output = document.createElement('canvas');
  output.width = box.width; output.height = box.height;
  output.getContext('2d').drawImage(full, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
  if (sticker) {
    const pixels = output.getContext('2d').getImageData(0, 0, box.width, box.height);
    drawSticker(output, pixels.data, box.width, box.height, sticker);
  }
  return output;
}

export function downloadPng(canvas, filename, onError) {
  canvas.toBlob(blob => {
    if (!blob) { onError('Unable to export this image.'); return; }
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = `${filename}-cutout.png`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }, 'image/png');
}
