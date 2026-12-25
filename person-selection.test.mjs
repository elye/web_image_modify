import test from 'node:test';
import assert from 'node:assert/strict';
import { confidenceToAlpha } from './person-selection.mjs';

test('converts person confidence into a soft mask with a clear background', () => {
  assert.equal(confidenceToAlpha(0), 0);
  assert.equal(confidenceToAlpha(0.35), 0);
  assert.equal(confidenceToAlpha(0.5), 128);
  assert.equal(confidenceToAlpha(0.65), 255);
  assert.equal(confidenceToAlpha(1), 255);
});
