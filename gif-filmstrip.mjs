export const GIF_TILE_STRIDE = 79;

export function gifTileWindow(count, scrollLeft, width) {
  const buffer = 4;
  return {
    start: Math.min(count, Math.max(0, Math.floor(scrollLeft / GIF_TILE_STRIDE) - buffer)),
    end: Math.min(count, Math.ceil((scrollLeft + width) / GIF_TILE_STRIDE) + buffer)
  };
}
