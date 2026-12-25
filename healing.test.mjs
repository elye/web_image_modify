import test from 'node:test';
import assert from 'node:assert/strict';
import { healStroke } from './healing.mjs';

function image(width, height, color) {
  return new Uint8ClampedArray(Array.from({ length: width * height }, () => color).flat());
}
function pixel(data, width, x, y) { return [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 4)]; }
function setPixel(data, width, x, y, color) { data.set(color, (y * width + x) * 4); }

test('heals a small spot from surrounding colors while preserving alpha and excluded pixels', () => {
  const width = 15, height = 15;
  const pixels = image(width, height, [20, 80, 200, 255]);
  const mask = image(width, height, [0, 0, 0, 255]);
  for (let y = 6; y <= 8; y++) for (let x = 6; x <= 8; x++) setPixel(pixels, width, x, y, [240, 10, 10, 128]);
  setPixel(mask, width, 6, 7, [0, 0, 0, 0]);
  const source = pixels.slice();
  healStroke(pixels, source, mask, width, height, { x: 7.5, y: 7.5 }, { x: 7.5, y: 7.5 }, 8);
  assert.deepEqual(pixel(pixels, width, 7, 7), [20, 80, 200, 128]);
  assert.deepEqual(pixel(pixels, width, 6, 7), [240, 10, 10, 128]);
  assert.deepEqual(pixel(pixels, width, 0, 0), [20, 80, 200, 255]);
});

test('ignores transparent and deselected colors when sampling', () => {
  const width = 15, height = 15;
  const pixels = image(width, height, [20, 80, 200, 255]);
  const mask = image(width, height, [0, 0, 0, 255]);
  setPixel(pixels, width, 7, 7, [240, 10, 10, 255]);
  setPixel(pixels, width, 2, 7, [255, 0, 0, 0]);
  setPixel(pixels, width, 12, 7, [255, 0, 0, 255]);
  setPixel(mask, width, 12, 7, [0, 0, 0, 0]);
  const source = pixels.slice();
  healStroke(pixels, source, mask, width, height, { x: 7.5, y: 7.5 }, { x: 7.5, y: 7.5 }, 8);
  assert.deepEqual(pixel(pixels, width, 7, 7), [20, 80, 200, 255]);
});

test('does not paint when no surrounding visible selected colors exist', () => {
  const width = 7, height = 7;
  const pixels = image(width, height, [100, 20, 30, 255]);
  const mask = image(width, height, [0, 0, 0, 0]);
  setPixel(mask, width, 3, 3, [0, 0, 0, 255]);
  const source = pixels.slice();
  healStroke(pixels, source, mask, width, height, { x: 3.5, y: 3.5 }, { x: 3.5, y: 3.5 }, 4);
  assert.deepEqual(pixels, source);
});

test('interpolates a dragged stroke without gaps', () => {
  const width = 30, height = 15;
  const pixels = image(width, height, [20, 80, 200, 255]);
  const mask = image(width, height, [0, 0, 0, 255]);
  for (let x = 5; x < 25; x++) setPixel(pixels, width, x, 7, [240, 10, 10, 255]);
  const source = pixels.slice();
  healStroke(pixels, source, mask, width, height, { x: 5.5, y: 7.5 }, { x: 24.5, y: 7.5 }, 8);
  for (let x = 6; x < 25; x++) assert.ok(pixel(pixels, width, x, 7)[0] < 200, `spot at x=${x} was not healed`);
});
