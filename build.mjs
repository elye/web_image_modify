import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = dirname(fileURLToPath(import.meta.url));
const output = resolve(root, 'dist');
const assets = ['index.html', 'style.css', 'app.mjs', 'selection.mjs', 'mask-brush.mjs', 'gif-playback.mjs', 'gif-filmstrip.mjs', 'person-selection.mjs', 'selfie_segmenter.tflite', 'MEDIAPIPE-LICENSE', 'healing.mjs', 'sticker.mjs', 'sticker-render.mjs', 'image-export.mjs', 'history.mjs', '_headers'];
const runtime = ['vision_bundle.mjs', ...['vision_wasm_internal.js', 'vision_wasm_internal.wasm', 'vision_wasm_nosimd_internal.js', 'vision_wasm_nosimd_internal.wasm'].map(file => `wasm/${file}`)];

await mkdir(output, { recursive: true });
await Promise.all(assets.map(async file => {
  await mkdir(dirname(resolve(output, file)), { recursive: true });
  await copyFile(resolve(root, file), resolve(output, file));
}));
await Promise.all(runtime.map(async file => {
  const source = resolve(root, 'node_modules/@mediapipe/tasks-vision', file);
  await Promise.all([root, output].map(async directory => {
    const destination = resolve(directory, 'vendor/mediapipe', file);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(source, destination);
  }));
}));
await Promise.all([root, output].map(directory => build({
  entryPoints: [resolve(root, 'gif-processing.mjs')],
  outfile: resolve(directory, 'vendor/gif-processing.mjs'),
  bundle: true, format: 'esm', platform: 'browser', minify: true
})));
console.log(`Prepared ${assets.length + runtime.length} files in dist/ and the local segmentation runtime`);
