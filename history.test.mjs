import test from 'node:test';
import assert from 'node:assert/strict';
import { createHistory } from './history.mjs';

test('undoes and redoes changes to different kinds of state', () => {
  const state = { mask: 'selected', image: 'original' };
  const history = createHistory(kind => ({ kind, data: state[kind] }), entry => { state[entry.kind] = entry.data; });
  history.save('mask'); state.mask = 'erased';
  history.save('image'); state.image = 'healed';
  history.undo();
  assert.deepEqual(state, { mask: 'erased', image: 'original' });
  history.undo();
  assert.deepEqual(state, { mask: 'selected', image: 'original' });
  history.redo(); history.redo();
  assert.deepEqual(state, { mask: 'erased', image: 'healed' });
  assert.equal(history.canUndo, true);
  assert.equal(history.canRedo, false);
});

test('a new edit clears redo, and history keeps only the last eight edits', () => {
  let value = 0;
  const history = createHistory(kind => ({ kind, data: value }), entry => { value = entry.data; });
  for (let i = 1; i <= 10; i++) { history.save('mask'); value = i; }
  for (let i = 0; i < 10; i++) history.undo();
  assert.equal(value, 2);
  assert.equal(history.canUndo, false);
  history.redo();
  history.save('mask');
  assert.equal(history.canRedo, false);
  history.clear();
  assert.equal(history.canUndo, false);
  assert.equal(history.canRedo, false);
});
