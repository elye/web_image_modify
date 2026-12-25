# Cutout Studio

A private, browser-based image cutout editor. Images are processed locally and are not uploaded to a server.

## Run

From this folder, start a local web server:

```sh
python3 -m http.server 8000
```

Open <http://localhost:8000> in a modern browser. No packages are required. Images up to 12 megapixels are supported.

## Make a cutout

1. Upload or drop an image. It starts fully selected, with nothing erased.
2. Choose **Magic picker** and click an area to toggle connected pixels of similar color: clicking a selected area removes it, while clicking an unselected area adds it. The picker stays within areas with the same selection state as the clicked pixel, so an erased line can act as a boundary. Click the erased area itself to restore it. Adjust color tolerance and click additional areas as needed. This is a color-based tool, not an AI object detector, so complex or similarly colored backgrounds may need manual refinement.
3. Use **Select all** or **Deselect all** above the canvas to change the current image at any time. Use **Keep brush** and **Erase brush** for refinement; undo and preview are also available. Editing remains active in preview mode, including on transparent areas. Keyboard shortcuts: `1`, `2`, `3` for tools, `Ctrl/Cmd+Z` for undo, and `Ctrl/Cmd+Shift+Z` for redo.
4. Export as a PNG with transparency. Disable **Trim transparent edges** to retain the original dimensions.

Brush size is measured in image pixels. Existing image transparency is preserved.

## Tests

```sh
node --test selection.test.mjs
```
