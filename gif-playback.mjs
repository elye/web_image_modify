export function gifPlaybackDelay(delay) {
  return delay <= 10 ? 100 : delay;
}

export function nextGifPlaybackFrame(index, length, repeats, repeat) {
  if (index < length - 1) return { index: index + 1, repeats };
  if (repeat === -1 || (repeat > 0 && repeats >= repeat)) return null;
  return { index: 0, repeats: repeats + 1 };
}
