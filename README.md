# Cutout Studio

A private, browser-based image cutout editor. Images are processed locally and are not uploaded to a server.

## Run

From this folder, start a local web server:

```sh
npm ci
npm run build
python3 -m http.server 8000
```

Open <http://localhost:8000> in a modern browser. Node.js and npm are needed to install the browser segmentation runtime. Images up to 12 megapixels are supported.
You can alternatively serve the built site with `python3 -m http.server 8000 --directory dist`.

## Deploy to Cloudflare

This is a static Cloudflare Workers site; image editing happens in the browser and images are never uploaded.

1. Build the deployable site:

   ```sh
   npm ci
   npm run build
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
2. Choose **Select person** to replace the selection with an automatically detected person. The model runs on your device; the image is not uploaded. It works best on portraits and may need brush refinement, especially for fine hair, distant people, or multiple people. The first use loads the model and runtime from this site.
   Alternatively, choose **Magic picker** and click an area to toggle connected pixels of similar color: clicking a selected area removes it, while clicking an unselected area adds it. The picker stays within areas with the same selection state as the clicked pixel, so an erased line can act as a boundary. Click the erased area itself to restore it. Adjust color tolerance and click additional areas as needed. This is a color-based tool, not an AI object detector, so complex or similarly colored backgrounds may need manual refinement.
3. Use **Select all** or **Deselect all** above the canvas to change the current image at any time. Use **Keep brush** and **Erase brush** for selection refinement. **Heal brush** blends small spots using nearby visible, selected colors without changing transparency; it works best on simple backgrounds and does not reconstruct complex textures. Undo and preview are also available, and editing remains active in preview mode. Keyboard shortcuts: `1`, `2`, `3`, `4` for tools, `Ctrl/Cmd+Z` for undo, and `Ctrl/Cmd+Shift+Z` for redo.
4. Optionally enable **Add sticker outline** to choose its thickness and color and add a soft drop shadow. Preview shows the effect around the current selection; editing remains available. Export as a PNG with transparency. Disable **Trim transparent edges** to retain the original image area. The outline and shadow add space around that area so they are not clipped.

Brush size is measured in image pixels. Existing image transparency is preserved.

## Animated GIFs

Upload a GIF and select its background with the **Magic picker**, or choose **Select person**. In **All frames** mode, picker clicks are repeated at the same coordinates on every frame, and person detection is performed separately on each frame. Picker clicks can select the wrong area if a subject moves over a clicked point, and person detection may vary between frames.

Use the frame number or previous/next buttons to inspect a particular frame. Navigation switches to **This frame only**, where Magic picker, keep/erase brushes, and select/deselect all refine only that frame. Frame-only edits are applied after all-frame edits and remain when you navigate away. Switch back to **All frames** for GIF-wide changes; that view excludes frame-only edits, which are still included in the exported GIF. Undo and redo work across frame changes. If no person is detected in a frame, use the frame-only tools to select what to keep; otherwise export stops.

Choose **Show frames** to display a vertically scrollable grid of edited-frame thumbnails below the image; click a tile to edit that frame. Thumbnails are prepared in the background and cached within a memory limit. **Play** prepares and plays the edited animation in the canvas using its frame timings and loop count. Editing is disabled while playing; pausing returns to the previous preview and edit modes. Very short delays of 10 ms or less are displayed as 100 ms. Preparing playback and updating thumbnails can take time, especially with person detection.

**Export GIF** preserves the animation's frame timing and loop count. GIF supports only fully transparent or opaque pixels, so edges may be less smooth. Healing, sticker effects, and trimming are unavailable for GIFs; output retains the original canvas size. GIFs are limited to 12 megapixels per frame and 40 million pixels across all frames. Processing stays on your device.

## Code structure

The editor and UI wiring live in `app.mjs`. Selection, healing, and sticker pixel operations have separate modules; `sticker-render.mjs` handles sticker preview and drawing, `image-export.mjs` prepares PNG output, `gif-processing.mjs` handles animated GIFs, and `history.mjs` manages undo and redo. The build bundles the GIF codecs locally. Add new browser modules to the asset list in `build.mjs` for deployment.

Person selection uses the Apache-2.0-licensed [MediaPipe Tasks Vision](https://www.npmjs.com/package/@mediapipe/tasks-vision) runtime and [Selfie Segmenter model](https://huggingface.co/litert-community/MediaPipe-ImageSegmenter-Selfie-Square); see [MEDIAPIPE-LICENSE](MEDIAPIPE-LICENSE). Both are served by this site, not a third-party API.

## Tests

```sh
node --test *.test.mjs
```
