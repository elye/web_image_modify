let segmenterPromise;

export class PersonModelLoadError extends Error {}

async function getSegmenter() {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const { FilesetResolver, ImageSegmenter } = await import('./vendor/mediapipe/vision_bundle.mjs');
      const wasm = new URL('./vendor/mediapipe/wasm', import.meta.url).href;
      const vision = await FilesetResolver.forVisionTasks(wasm);
      return ImageSegmenter.createFromOptions(vision, {
        baseOptions: { modelAssetPath: new URL('./selfie_segmenter.tflite', import.meta.url).href, delegate: 'CPU' },
        runningMode: 'IMAGE',
        outputCategoryMask: false,
        outputConfidenceMasks: true
      });
    })().catch(error => {
      segmenterPromise = undefined;
      throw new PersonModelLoadError('Unable to load the person segmentation model.', { cause: error });
    });
  }
  return segmenterPromise;
}

export function confidenceToAlpha(confidence) {
  return Math.round(Math.max(0, Math.min(1, (confidence - 0.35) / 0.3)) * 255);
}

export async function selectPerson(image) {
  const segmenter = await getSegmenter();
  const source = document.createElement('canvas');
  source.width = image.width; source.height = image.height;
  source.getContext('2d').putImageData(image, 0, 0);

  const input = document.createElement('canvas');
  const scale = Math.min(1, 1024 / Math.max(image.width, image.height));
  input.width = Math.max(1, Math.round(image.width * scale));
  input.height = Math.max(1, Math.round(image.height * scale));
  input.getContext('2d').drawImage(source, 0, 0, input.width, input.height);

  let result;
  segmenter.segment(input, segmentation => {
    const mask = segmentation.confidenceMasks?.[0];
    if (!mask) throw new Error('Person segmentation returned no confidence mask.');
    const confidence = mask.getAsFloat32Array();
    const smallMask = document.createElement('canvas');
    smallMask.width = mask.width; smallMask.height = mask.height;
    const smallCtx = smallMask.getContext('2d');
    const data = smallCtx.createImageData(mask.width, mask.height);
    let found = false;
    for (let i = 0; i < confidence.length; i++) {
      const alpha = confidenceToAlpha(confidence[i]);
      data.data[i * 4] = data.data[i * 4 + 1] = data.data[i * 4 + 2] = 255;
      data.data[i * 4 + 3] = alpha;
      if (alpha >= 128) found = true;
    }
    if (!found) return;
    smallCtx.putImageData(data, 0, 0);
    const fullMask = document.createElement('canvas');
    fullMask.width = image.width; fullMask.height = image.height;
    const fullCtx = fullMask.getContext('2d');
    fullCtx.drawImage(smallMask, 0, 0, image.width, image.height);
    result = fullCtx.getImageData(0, 0, image.width, image.height);
  });
  return result;
}
