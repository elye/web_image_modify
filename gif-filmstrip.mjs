export const GIF_TILE_STRIDE = 79;

export function gifTileColumns(width) {
  return Math.max(1, Math.floor((width + 7) / GIF_TILE_STRIDE));
}

export function gifTileWindow(count, scrollTop, height, columns) {
  const buffer = 2;
  return {
    start: Math.min(count, Math.max(0, Math.floor(scrollTop / GIF_TILE_STRIDE) - buffer) * columns),
    end: Math.min(count, (Math.ceil((scrollTop + height) / GIF_TILE_STRIDE) + buffer) * columns)
  };
}
