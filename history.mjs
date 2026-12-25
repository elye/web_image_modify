export function createHistory(capture, apply) {
  let undoEntries = [], redoEntries = [];
  return {
    get canUndo() { return undoEntries.length > 0; },
    get canRedo() { return redoEntries.length > 0; },
    clear() { undoEntries = []; redoEntries = []; },
    save(kind) {
      const entry = capture(kind);
      undoEntries.push(entry);
      if (undoEntries.length > 8) undoEntries.shift();
      redoEntries = [];
      return entry;
    },
    undo() {
      if (!undoEntries.length) return;
      const entry = undoEntries.pop();
      redoEntries.push(capture(entry.kind));
      apply(entry);
    },
    redo() {
      if (!redoEntries.length) return;
      const entry = redoEntries.pop();
      undoEntries.push(capture(entry.kind));
      apply(entry);
    }
  };
}
