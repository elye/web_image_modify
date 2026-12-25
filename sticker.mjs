// Add a round outline behind the visible pixels, with room on every side.
export function makeSticker(pixels, width, height, radius, color = [255, 255, 255]) {
  const outWidth = width + radius * 2, outHeight = height + radius * 2;
  const distances = new Float64Array(outWidth * outHeight);
  const far = 1e15;
  for (let y = 0; y < outHeight; y++) {
    let nearest = -far;
    for (let x = 0; x < outWidth; x++) {
      const sourceX = x - radius, sourceY = y - radius;
      if (sourceX >= 0 && sourceX < width && sourceY >= 0 && sourceY < height &&
          pixels[(sourceY * width + sourceX) * 4 + 3]) nearest = x;
      distances[y * outWidth + x] = (x - nearest) ** 2;
    }
    nearest = far;
    for (let x = outWidth - 1; x >= 0; x--) {
      const sourceX = x - radius, sourceY = y - radius;
      if (sourceX >= 0 && sourceX < width && sourceY >= 0 && sourceY < height &&
          pixels[(sourceY * width + sourceX) * 4 + 3]) nearest = x;
      const index = y * outWidth + x;
      distances[index] = Math.min(distances[index], (x - nearest) ** 2, far);
    }
  }

  const sites = new Int32Array(outHeight), boundaries = new Float64Array(outHeight + 1);
  const column = new Float64Array(outHeight);
  const result = new Uint8ClampedArray(outWidth * outHeight * 4);
  for (let x = 0; x < outWidth; x++) {
    for (let y = 0; y < outHeight; y++) column[y] = distances[y * outWidth + x];
    let k = 0;
    sites[0] = 0; boundaries[0] = -Infinity; boundaries[1] = Infinity;
    for (let y = 1; y < outHeight; y++) {
      let intersection;
      do {
        const previous = sites[k];
        intersection = ((column[y] + y * y) - (column[previous] + previous * previous)) / (2 * (y - previous));
        if (intersection <= boundaries[k]) k--;
        else break;
      } while (k >= 0);
      k++; sites[k] = y; boundaries[k] = intersection; boundaries[k + 1] = Infinity;
    }
    k = 0;
    for (let y = 0; y < outHeight; y++) {
      while (boundaries[k + 1] < y) k++;
      const distance = Math.sqrt((y - sites[k]) ** 2 + column[sites[k]]);
      const outlineAlpha = Math.max(0, Math.min(1, radius + .5 - distance));
      const sourceX = x - radius, sourceY = y - radius;
      const sourceIndex = (sourceY * width + sourceX) * 4;
      const inside = sourceX >= 0 && sourceX < width && sourceY >= 0 && sourceY < height;
      const alpha = inside ? pixels[sourceIndex + 3] / 255 : 0;
      const combinedAlpha = alpha + outlineAlpha * (1 - alpha);
      const index = (y * outWidth + x) * 4;
      if (!combinedAlpha) continue;
      for (let c = 0; c < 3; c++) {
        result[index + c] = ((inside ? pixels[sourceIndex + c] : 0) * alpha + color[c] * outlineAlpha * (1 - alpha)) / combinedAlpha;
      }
      result[index + 3] = combinedAlpha * 255;
    }
  }
  return { data: result, width: outWidth, height: outHeight };
}
