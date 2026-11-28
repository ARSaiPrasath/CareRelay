import { SOURCE_TEXT_LIMIT } from './import-care';

export const SOURCE_FILE_LIMIT = 12 * 1024 * 1024;

type TextDetection = { detect(image: ImageBitmap): Promise<Array<{ rawValue: string }>> };
type TextDetectorConstructor = new () => TextDetection;

export async function readSourceFile(file: File): Promise<{ text: string; note?: string }> {
  if (file.size > SOURCE_FILE_LIMIT) return { text: '', note: 'Use a synthetic file under 12 MB, or paste its instructions.' };

  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return readPDF(file);
  if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif|tiff?)$/i.test(file.name)) return readImage(file);
  if (file.type.startsWith('text/') || /\.(txt|md|text|csv|vtt|srt|json)$/i.test(file.name)) {
    const text = (await file.text()).replace(/^\uFEFF/, '').trim();
    if (!text) return { text: '', note: 'This file is empty. Enter its instructions manually.' };
    return limitText(text);
  }
  return { text: '', note: 'Choose a PDF, image, or text file, or paste its instructions.' };
}

function limitText(text: string) {
  if (text.length <= SOURCE_TEXT_LIMIT) return { text };
  return { text: text.slice(0, SOURCE_TEXT_LIMIT), note: 'This source was shortened. Add any remaining instructions separately.' };
}

async function readPDF(file: File) {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), useWasm: false });

  try {
    const document = await task.promise;
    const pages: string[] = [];
    const pageLimit = Math.min(document.numPages, 30);
    let unreadablePages = 0;
    for (let index = 1; index <= pageLimit; index++) {
      const page = await document.getPage(index);
      const { items } = await page.getTextContent();
      const pageText = items.map(item => 'str' in item ? `${item.str}${item.hasEOL ? '\n' : ' '}` : '').join('').trim();
      if (pageText) pages.push(pageText);
      else unreadablePages++;
      page.cleanup();
    }
    const text = pages.join('\n\n');
    if (!text) return { text: '', note: 'This PDF has no readable text. Paste or dictate instructions from the original.' };
    const result = limitText(text);
    if (unreadablePages || pageLimit < document.numPages) {
      return { ...result, note: 'Only part of the PDF was read. Compare the draft with the original and enter any missing instructions.' };
    }
    return result;
  } finally {
    await task.destroy();
  }
}

async function readImage(file: File) {
  const Detector = (globalThis as typeof globalThis & { TextDetector?: TextDetectorConstructor }).TextDetector;
  if (Detector) {
    let bitmap: ImageBitmap | undefined;
    try {
      bitmap = await createImageBitmap(file);
      const lines = await new Detector().detect(bitmap);
      const text = lines.map(line => line.rawValue).join('\n').trim();
      if (text) return { ...limitText(text), note: 'Image text may be incomplete. Compare it with the image before importing.' };
    } catch {
      // Continue with the bundled OCR worker.
    } finally {
      bitmap?.close();
    }
  }
  try {
    const text = await recognizeEnglishImage(file);
    if (text) {
      const result = limitText(text);
      return { ...result, note: result.note ?? 'English OCR may miss or misread text. Compare it with the image before importing.' };
    }
  } catch {
    // The local preview remains available for manual entry.
  }
  return { text: '', note: 'No readable image text was found. Read the preview and paste or dictate its instructions.' };
}

async function recognizeEnglishImage(file: File): Promise<string> {
  const { createWorker, OEM } = await import('tesseract.js');
  let timeLimit: ReturnType<typeof setTimeout> | undefined;
  let reportFailure: (error: Error) => void = () => undefined;
  const failure = new Promise<never>((_, reject) => {
    reportFailure = reject;
    timeLimit = setTimeout(() => reject(new Error('Image OCR timed out')), 30_000);
  });
  const worker = createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: '/ocr/worker.min.js',
    corePath: '/ocr/tesseract-core-lstm.wasm.js',
    langPath: '/ocr',
    cacheMethod: 'none',
    workerBlobURL: false,
    errorHandler: (error: unknown) => reportFailure(new Error(String(error))),
  });
  try {
    const result = await Promise.race([worker.then(engine => engine.recognize(file)), failure]);
    return result.data.text.trim();
  } finally {
    clearTimeout(timeLimit);
    void worker.then(engine => engine.terminate()).catch(() => undefined);
  }
}
