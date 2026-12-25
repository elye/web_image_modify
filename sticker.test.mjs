import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSticker } from './sticker.mjs';

const pixel = (image, x, y) => [...image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)];

test('adds a round outline without clipping an opaque subject', () => {
  const image = makeSticker(new Uint8ClampedArray([10, 20, 30, 255]), 1, 1, 2);
  assert.equal(image.width, 5);
  assert.equal(image.height, 5);
  assert.deepEqual(pixel(image, 2, 2), [10, 20, 30, 255]);
  assert.deepEqual(pixel(image, 0, 2), [255, 255, 255, 128]);
  assert.deepEqual(pixel(image, 0, 0), [0, 0, 0, 0]);
});

test('composites behind partially transparent pixels and preserves empty images', () => {
  const image = makeSticker(new Uint8ClampedArray([0, 0, 0, 128]), 1, 1, 1);
  assert.deepEqual(pixel(image, 1, 1), [127, 127, 127, 255]);
  const empty = makeSticker(new Uint8ClampedArray(16), 2, 2, 1);
  assert.ok(empty.data.every(value => value === 0));
});

test('uses the chosen outline color and composites it behind the subject', () => {
  const image = makeSticker(new Uint8ClampedArray([200, 100, 50, 128]), 1, 1, 1, [20, 40, 60]);
  assert.deepEqual(pixel(image, 0, 1), [20, 40, 60, 128]);
  assert.deepEqual(pixel(image, 1, 1), [110, 70, 55, 255]);
});

test('distance to the nearest visible pixel determines the outline', () => {
  const width = 4, height = 3, radius = 2;
  const pixels = new Uint8ClampedArray(width * height * 4);
  const points = [[0, 0], [3, 1], [1, 2]];
  for (const [x, y] of points) pixels[(y * width + x) * 4 + 3] = 255;
  const image = makeSticker(pixels, width, height, radius);
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    const distance = Math.min(...points.map(([px, py]) => Math.hypot(x - radius - px, y - radius - py)));
    const expected = Math.round(Math.max(0, Math.min(1, radius + .5 - distance)) * 255);
    assert.equal(pixel(image, x, y)[3], expected, `at ${x},${y}`);
  }
});
