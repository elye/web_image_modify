# Cutout Studio

A private, browser-based image cutout editor. Images are processed locally and are not uploaded to a server.

## Run

From this folder, start a local web server:

```sh
python3 -m http.server 8000
```

Open <http://localhost:8000> in a modern browser. No packages are required. Images up to 12 megapixels are supported.

## Deploy to Cloudflare

This is a static Cloudflare Workers site; image editing happens in the browser and images are never uploaded.

1. Build the deployable site:

   ```sh
   node build.mjs
   ```

2. Sign in to Cloudflare once:

   ```sh
   npx wrangler login
   ```

3. Deploy from this folder:

   ```sh
   npx wrangler deploy
   ```

The Wrangler configuration deploys the files in `dist/` as the `cutout-studio` Worker. Change `name` in `wrangler.toml` if you want a different Worker name. Add a custom domain from the Worker in the Cloudflare dashboard.

## Make a cutout

1. Upload or drop an image. It starts fully selected, with nothing erased.
2. Choose **Magic picker** and click an area to toggle connected pixels of similar color: clicking a selected area removes it, while clicking an unselected area adds it. The picker stays within areas with the same selection state as the clicked pixel, so an erased line can act as a boundary. Click the erased area itself to restore it. Adjust color tolerance and click additional areas as needed. This is a color-based tool, not an AI object detector, so complex or similarly colored backgrounds may need manual refinement.
3. Use **Select all** or **Deselect all** above the canvas to change the current image at any time. Use **Keep brush** and **Erase brush** for selection refinement. **Heal brush** blends small spots using nearby visible, selected colors without changing transparency; it works best on simple backgrounds and does not reconstruct complex textures. Undo and preview are also available, and editing remains active in preview mode. Keyboard shortcuts: `1`, `2`, `3`, `4` for tools, `Ctrl/Cmd+Z` for undo, and `Ctrl/Cmd+Shift+Z` for redo.
4. Optionally enable **Add sticker outline** to choose its thickness and color and add a soft drop shadow. Preview shows the effect around the current selection; editing remains available. Export as a PNG with transparency. Disable **Trim transparent edges** to retain the original image area. The outline and shadow add space around that area so they are not clipped.

Brush size is measured in image pixels. Existing image transparency is preserved.

## Code structure

The editor and UI wiring live in `app.mjs`. Selection, healing, and sticker pixel operations have separate modules; `sticker-render.mjs` handles sticker preview and drawing, `image-export.mjs` prepares PNG output, and `history.mjs` manages undo and redo. Add new browser modules to the asset list in `build.mjs` for deployment.

## Tests

```sh
node --test *.test.mjs
```
