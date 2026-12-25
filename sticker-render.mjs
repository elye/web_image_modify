import { makeSticker } from './sticker.mjs';

export function drawSticker(target, pixels, width, height, { radius, color, shadow }) {
  const rgb = [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16));
  const sticker = makeSticker(pixels, width, height, radius, rgb);
  const shadowPadding = shadow ? 24 : 0;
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

export function renderStickerPreview(canvas, previewCanvas, wrapper, pixels, options) {
  previewCanvas.hidden = !options;
  canvas.classList.toggle('sticker-preview-active', Boolean(options));
  wrapper.style.maxWidth = '';
  wrapper.style.maxHeight = '';
  wrapper.style.margin = '';
  if (!options) return;

  const padding = drawSticker(previewCanvas, pixels, canvas.width, canvas.height, options);
  wrapper.style.maxWidth = `calc(100% - ${Math.max(48, padding * 2)}px)`;
  wrapper.style.maxHeight = 'none';
  wrapper.style.margin = `${padding}px 0`;
  previewCanvas.style.left = `${-padding / canvas.width * 100}%`;
  previewCanvas.style.top = `${-padding / canvas.height * 100}%`;
  previewCanvas.style.width = `${previewCanvas.width / canvas.width * 100}%`;
  previewCanvas.style.height = `${previewCanvas.height / canvas.height * 100}%`;
}
