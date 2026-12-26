import test from 'node:test';
import assert from 'node:assert/strict';
import gifenc from 'gifenc';
import { readGif, gifFrames, encodeGif, applyGifMask } from './gif-processing.mjs';
import { gifPlaybackDelay, nextGifPlaybackFrame } from './gif-playback.mjs';
import { gifTileColumns, gifTileWindow } from './gif-filmstrip.mjs';

function animation(repeat = 3) {
  const encoder = gifenc.GIFEncoder();
  encoder.writeFrame(new Uint8Array([0, 1, 0]), 3, 1, {
    palette: [[0, 255, 0], [255, 0, 0]], delay: 50, repeat, dispose: 1
  });
  encoder.writeFrame(new Uint8Array([0, 0, 1]), 3, 1, {
    palette: [[0, 0, 255], [255, 0, 0]], delay: 120, dispose: 1
  });
  encoder.finish();
  return readGif(encoder.bytes().buffer);
}

const options = overrides => ({
  mode: 'all', actions: [], selectPerson: () => { throw new Error('Unexpected person selection'); },
  onProgress: () => {}, shouldCancel: () => false, ...overrides
});

test('preview and export use the same one-bit GIF transparency', () => {
  const pixels = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 128, 70, 80, 90, 255]);
  const mask = new Uint8ClampedArray([0, 0, 0, 127, 0, 0, 0, 255, 0, 0, 0, 128]);
  applyGifMask(pixels, mask);
  assert.deepEqual([pixels[3], pixels[7], pixels[11]], [0, 255, 255]);
});

test('playback respects frame delays, finite repeats, and infinite loops', () => {
  assert.equal(gifPlaybackDelay(0), 100);
  assert.equal(gifPlaybackDelay(10), 100);
  assert.equal(gifPlaybackDelay(20), 20);
  assert.deepEqual(nextGifPlaybackFrame(0, 2, 0, -1), { index: 1, repeats: 0 });
  assert.equal(nextGifPlaybackFrame(1, 2, 0, -1), null);
  assert.deepEqual(nextGifPlaybackFrame(1, 2, 0, 1), { index: 0, repeats: 1 });
  assert.equal(nextGifPlaybackFrame(1, 2, 1, 1), null);
  assert.deepEqual(nextGifPlaybackFrame(1, 2, 5, 0), { index: 0, repeats: 6 });
});

test('frame grid renders a bounded window of rows across scrolling and resizing', () => {
  assert.equal(gifTileColumns(230), 3);
  assert.equal(gifTileColumns(71), 1);
  assert.deepEqual(gifTileWindow(1000, 0, 158, 3), { start: 0, end: 12 });
  assert.deepEqual(gifTileWindow(1000, 790, 158, 3), { start: 24, end: 42 });
  assert.deepEqual(gifTileWindow(10, 7900, 158, 3), { start: 10, end: 10 });
});

test('reapplies picker points independently and preserves animation timing and loop count', async () => {
  const gif = animation();
  const result = await encodeGif(gif, options({ actions: [{ x: 0, y: 0, tolerance: 0 }] }));
  const output = readGif(result.bytes.buffer);
  const frames = [...gifFrames(output)];
  assert.equal(output.repeat, 3);
  assert.deepEqual(frames.map(frame => frame.delay), [50, 120]);
  assert.deepEqual(frames.map(frame => [frame.data[3], frame.data[7], frame.data[11]]), [[0, 255, 255], [0, 0, 255]]);
  assert.equal(result.missed, 0);
});

test('preserves non-looping GIFs and does not retain previous-frame pixels', async () => {
  const result = await encodeGif(animation(-1), options({ actions: [{ x: 0, y: 0, tolerance: 0 }] }));
  const output = readGif(result.bytes.buffer);
  const frames = [...gifFrames(output)];
  assert.equal(output.repeat, -1);
  assert.equal(frames[1].data[7], 0);
});

test('applies frame-specific picker and select-all edits after the GIF-wide selection', async () => {
  const result = await encodeGif(animation(), options({
    actions: [{ x: 0, y: 0, tolerance: 0 }],
    frameActions: {
      0: [{ type: 'wand', x: 2, y: 0, tolerance: 0, selected: false }],
      1: [{ type: 'fill', selected: true }]
    }
  }));
  const frames = [...gifFrames(readGif(result.bytes.buffer))];
  assert.deepEqual(frames.map(frame => [frame.data[3], frame.data[7], frame.data[11]]), [[0, 255, 0], [255, 255, 255]]);
});

test('frame-only picker removals do not reverse when an all-frame edit already removed the region', async () => {
  const result = await encodeGif(animation(), options({
    actions: [{ x: 0, y: 0, tolerance: 0 }],
    frameActions: { 1: [{ type: 'wand', x: 1, y: 0, tolerance: 0, selected: false }] }
  }));
  const frames = [...gifFrames(readGif(result.bytes.buffer))];
  assert.deepEqual([frames[1].data[3], frames[1].data[7], frames[1].data[11]], [0, 0, 255]);
});

test('composites partial frames and restores the previous canvas for disposal 3', () => {
  const gif = animation();
  const second = gif.frames[1];
  second.image.descriptor.left = 1;
  second.image.descriptor.width = 1;
  second.gce.extras.disposal = 3;
  gif.frames.push({ ...second, gce: { ...second.gce, extras: { ...second.gce.extras, disposal: 1 } },
    image: { ...second.image, descriptor: { ...second.image.descriptor, left: 2 } } });
  const frames = [...gifFrames(gif)];
  assert.deepEqual([...frames[1].data], [0,255,0,255, 0,0,255,255, 0,255,0,255]);
  assert.deepEqual([...frames[2].data], [0,255,0,255, 255,0,0,255, 0,0,255,255]);
});

test('person selection is invoked for each frame and missing detections stop export', async () => {
  const previous = globalThis.ImageData;
  globalThis.ImageData = class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
  try {
    let calls = 0;
    await assert.rejects(encodeGif(animation(), options({
      mode: 'person',
      selectPerson: image => ++calls === 1 ? { data: new Uint8ClampedArray(image.data.length).fill(255) } : null
    })), /No person found in frame 2/);
    assert.equal(calls, 2);
  } finally { globalThis.ImageData = previous; }
});

test('encodes a separately detected person in each frame', async () => {
  const previous = globalThis.ImageData;
  globalThis.ImageData = class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
  try {
    let calls = 0;
    const result = await encodeGif(animation(), options({
      mode: 'person',
      selectPerson: image => {
        calls++;
        const mask = new Uint8ClampedArray(image.data.length);
        for (let i = 0; i < mask.length; i += 4) mask[i + 3] = image.data[i] > 200 ? 255 : 0;
        return { data: mask };
      }
    }));
    assert.equal(calls, 2);
    assert.deepEqual([...gifFrames(readGif(result.bytes.buffer))].map(frame => [frame.data[3], frame.data[7], frame.data[11]]),
      [[0, 255, 0], [0, 0, 255]]);
  } finally { globalThis.ImageData = previous; }
});

test('allows an explicit frame selection to recover a missing person detection', async () => {
  const previous = globalThis.ImageData;
  globalThis.ImageData = class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
  try {
    let calls = 0;
    const result = await encodeGif(animation(), options({
      mode: 'person',
      selectPerson: image => ++calls === 1 ? { data: new Uint8ClampedArray(image.data.length).fill(255) } : null,
      frameActions: { 1: [{ type: 'fill', selected: true }] }
    }));
    assert.deepEqual([...gifFrames(readGif(result.bytes.buffer))][1].data.filter((_, i) => i % 4 === 3),
      new Uint8ClampedArray([255, 255, 255]));
  } finally { globalThis.ImageData = previous; }
});

test('rejects a missing person when frame edits still produce a transparent frame', async () => {
  const previous = globalThis.ImageData;
  globalThis.ImageData = class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
  try {
    await assert.rejects(encodeGif(animation(), options({
      mode: 'person',
      selectPerson: () => null,
      frameActions: { 0: [{ type: 'fill', selected: false }] }
    })), /No person found in frame 1/);
  } finally { globalThis.ImageData = previous; }
});

test('stops export when the image changes', async () => {
  await assert.rejects(encodeGif(animation(), options({ shouldCancel: () => true })), /Image changed/);
});
