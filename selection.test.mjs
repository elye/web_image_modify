import test from 'node:test';
import assert from 'node:assert/strict';
import { selectRegion, selectionBounds, toggleRegion } from './selection.mjs';

const rgba = (...pixels) => new Uint8ClampedArray(pixels.flat());
test('selects only connected, similar, visible pixels', () => {
  const pixels = rgba([100,100,100,255], [110,100,100,255], [0,0,0,255], [100,100,100,255], [0,0,0,255], [100,100,100,0]);
  assert.deepEqual([...selectRegion(pixels, 3, 2, 0, 0, 6)], [1,1,0,1,0,0]);
  assert.deepEqual([...selectRegion(pixels, 3, 2, 0, 0, 0)], [1,0,0,1,0,0]);
  assert.deepEqual([...selectRegion(pixels, 3, 2, 2, 1, 100)], [0,0,0,0,0,0]);
});
test('does not wrap across rows or join disconnected matching colors', () => {
  const pixels = rgba([0,0,0,255], [255,255,255,255], [255,255,255,255], [0,0,0,255]);
  assert.deepEqual([...selectRegion(pixels, 2, 2, 1, 0, 0)], [0,1,0,0]);
});
test('selection boundaries stop flood fill in either direction', () => {
  const pixels = rgba(...Array.from({ length: 5 }, () => [100,100,100,255]));
  const mask = rgba([0,0,0,255], [0,0,0,128], [0,0,0,0], [0,0,0,255], [0,0,0,255]);
  assert.deepEqual([...selectRegion(pixels, 5, 1, 0, 0, 0, mask)], [1,1,0,0,0]);
  assert.deepEqual([...selectRegion(pixels, 5, 1, 2, 0, 0, mask)], [0,0,1,0,0]);
  assert.deepEqual([...selectRegion(pixels, 5, 1, 4, 0, 0, mask)], [0,0,0,1,1]);
  toggleRegion(mask, new Uint8Array([0,0,1,0,0]), 2);
  assert.deepEqual([...selectRegion(pixels, 5, 1, 0, 0, 0, mask)], [1,1,1,1,1]);
});
test('toggles the matching region based on the clicked pixel, leaving other pixels unchanged', () => {
  const mask = rgba([0,0,0,0], [0,0,0,255], [0,0,0,128]);
  const region = new Uint8Array([1,1,0]);
  toggleRegion(mask, region, 0);
  assert.deepEqual([mask[3], mask[7], mask[11]], [255,255,128]);
  toggleRegion(mask, region, 1);
  assert.deepEqual([mask[3], mask[7], mask[11]], [0,0,128]);
});
test('a partially selected clicked pixel is treated as selected', () => {
  const mask = rgba([0,0,0,20], [0,0,0,0]);
  toggleRegion(mask, new Uint8Array([1,1]), 0);
  assert.deepEqual([mask[3], mask[7]], [0,0]);
});
test('finds the smallest bounding box, or no bounds for an empty selection', () => {
  const mask = new Uint8ClampedArray(4 * 4 * 3);
  assert.equal(selectionBounds(mask, 4, 3), null);
  mask[(1 * 4 + 1) * 4 + 3] = 255;
  mask[(2 * 4 + 3) * 4 + 3] = 128;
  assert.deepEqual(selectionBounds(mask, 4, 3), { x: 1, y: 1, width: 3, height: 2 });
});
