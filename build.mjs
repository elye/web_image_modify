import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const output = resolve(root, 'dist');
const assets = ['index.html', 'style.css', 'app.mjs', 'selection.mjs', 'healing.mjs', 'sticker.mjs', 'sticker-render.mjs', 'image-export.mjs', 'history.mjs', '_headers'];

await mkdir(output, { recursive: true });
await Promise.all(assets.map(file => copyFile(resolve(root, file), resolve(output, file))));
console.log(`Prepared ${assets.length} files in dist/`);
