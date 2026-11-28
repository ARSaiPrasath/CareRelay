import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const destination = fileURLToPath(new URL("../public/ocr/", import.meta.url));
const workerDirectory = dirname(require.resolve("tesseract.js/package.json"));
const coreDirectory = dirname(require.resolve("tesseract.js-core/package.json"));
const languagesDirectory = dirname(require.resolve("@tesseract.js-data/eng/package.json"));
const assets = [
  [join(workerDirectory, "dist", "worker.min.js"), "worker.min.js"],
  [join(coreDirectory, "tesseract-core-lstm.wasm.js"), "tesseract-core-lstm.wasm.js"],
  [join(languagesDirectory, "4.0.0_best_int", "eng.traineddata.gz"), "eng.traineddata.gz"],
];

await mkdir(destination, { recursive: true });
await Promise.all(assets.map(([source, name]) => copyFile(source, join(destination, name))));
