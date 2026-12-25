export function healStroke(pixels, source, mask, width, height, from, to, diameter) {
  const radius = Math.max(1, diameter / 2);
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  if (distance === 0) { healDab(pixels, source, mask, width, height, from.x, from.y, radius); return; }
  const steps = Math.ceil(distance / Math.max(1, radius / 2));
  for (let step = 1; step <= steps; step++) {
    const t = step / steps;
    healDab(pixels, source, mask, width, height,
      from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t, radius);
  }
}

function healDab(pixels, source, mask, width, height, centerX, centerY, radius) {
  const outer = radius * 1.75;
  const stride = Math.max(1, Math.floor(radius / 8));
  let red = 0, green = 0, blue = 0, total = 0;
  for (let dy = -Math.ceil(outer); dy <= outer; dy += stride) {
    for (let dx = -Math.ceil(outer); dx <= outer; dx += stride) {
      const distance = Math.hypot(dx, dy);
      if (distance < radius * 1.15 || distance > outer) continue;
      const x = Math.floor(centerX + dx), y = Math.floor(centerY + dy);
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const i = (y * width + x) * 4;
      const weight = source[i + 3] * mask[i + 3] / 65025;
      red += source[i] * weight; green += source[i + 1] * weight; blue += source[i + 2] * weight; total += weight;
    }
  }
  if (!total) return;
  red /= total; green /= total; blue /= total;
  const left = Math.max(0, Math.floor(centerX - radius)), right = Math.min(width - 1, Math.ceil(centerX + radius));
  const top = Math.max(0, Math.floor(centerY - radius)), bottom = Math.min(height - 1, Math.ceil(centerY + radius));
  for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
    const distance = Math.hypot(x + 0.5 - centerX, y + 0.5 - centerY);
    if (distance >= radius) continue;
    const i = (y * width + x) * 4;
    if (!pixels[i + 3] || !mask[i + 3]) continue;
    const opacity = Math.min(1, (radius - distance) / Math.max(1, radius * 0.35)) * mask[i + 3] / 255;
    pixels[i] += (red - pixels[i]) * opacity;
    pixels[i + 1] += (green - pixels[i + 1]) * opacity;
    pixels[i + 2] += (blue - pixels[i + 2]) * opacity;
  }
}
