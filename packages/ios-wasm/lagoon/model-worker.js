// The models an app's lagoon asks (stage.mjs --model): ONNX Runtime on a thread of its own, which the engine starts
// at the first question, so that a page nobody asks sends no model. In the order asked: `picture`, an image file's
// pixels, and `run`, a model's answer. One thread of processor: more would need a cross-origin isolated page.
import * as ort from './onnxruntime/ort.wasm.min.mjs';

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('./onnxruntime/', import.meta.url).href;
const sessions = new Map();
const open = (name) => {
  if (!sessions.has(name)) {
    const opened = ort.InferenceSession.create(new URL(`models/${name}.onnx`, import.meta.url).href, { executionProviders: ['wasm'] });
    sessions.set(name, opened);
    opened.catch(() => sessions.delete(name)); // a download that failed is tried again at the next question
  }
  return sessions.get(name);
};

/** What a model with one input and one output says of `numbers`. */
async function run({ name, numbers }) {
  const session = await open(name);
  const [input] = session.inputMetadata, [output] = session.outputNames;
  const answer = await session.run({ [input.name]: new ort.Tensor('float32', numbers, input.shape) });
  return { numbers: answer[output].data.slice() };
}

/** 0xAARRGGBB, row by row, turned as the photo was taken. */
async function picture({ bytes }) {
  const bitmap = await createImageBitmap(new Blob([bytes]), { premultiplyAlpha: 'none' });
  const { width, height } = bitmap;
  const g = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  g.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { data } = g.getImageData(0, 0, width, height);
  const numbers = new Int32Array(width * height);
  for (let i = 0, p = 0; i < numbers.length; i++, p += 4) numbers[i] = (data[p + 3] << 24) | (data[p] << 16) | (data[p + 1] << 8) | data[p + 2];
  return { numbers, width, height };
}

let turn = Promise.resolve();
onmessage = ({ data: m }) => {
  turn = turn.then(async () => {
    try {
      const answer = await (m.type === 'run' ? run(m) : picture(m));
      postMessage({ id: m.id, ...answer }, [answer.numbers.buffer]);
    } catch (e) {
      postMessage({ id: m.id, failed: String(e?.message ?? e) });
    }
  });
};
