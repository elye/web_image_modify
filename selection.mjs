// Select a connected region with matching colors and, when provided, selection state.
export function selectRegion(pixels, width, height, x, y, tolerance, mask) {
  const result = new Uint8Array(width * height);
  x = Math.floor(x); y = Math.floor(y);
  if (x < 0 || y < 0 || x >= width || y >= height) return result;
  const start = y * width + x;
  if (pixels[start * 4 + 3] === 0) return result;
  const visited = new Uint8Array(result.length);
  const queue = new Uint32Array(result.length);
  const offset = start * 4;
  const red = pixels[offset], green = pixels[offset + 1], blue = pixels[offset + 2];
  const selected = mask ? mask[offset + 3] > 0 : false;
  const limit = tolerance * tolerance * 3;
  let head = 0, tail = 0;
  queue[tail++] = start;
  visited[start] = 1;
  while (head < tail) {
    const index = queue[head++], i = index * 4;
    const dr = pixels[i] - red, dg = pixels[i + 1] - green, db = pixels[i + 2] - blue;
    if (!pixels[i + 3] || (mask && (mask[i + 3] > 0) !== selected) || dr * dr + dg * dg + db * db > limit) continue;
    result[index] = 1;
    const column = index % width;
    if (column > 0) enqueue(index - 1);
    if (column < width - 1) enqueue(index + 1);
    if (index >= width) enqueue(index - width);
    if (index < width * (height - 1)) enqueue(index + width);
  }
  return result;
  function enqueue(index) {
    if (!visited[index]) { visited[index] = 1; queue[tail++] = index; }
  }
}

export function toggleRegion(mask, region, seedIndex) {
  const alpha = mask[seedIndex * 4 + 3] ? 0 : 255;
  for (let i = 0; i < region.length; i++) if (region[i]) mask[i * 4 + 3] = alpha;
}

export function selectionBounds(mask, width, height) {
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (mask[(y * width + x) * 4 + 3]) {
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
  }
  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}
