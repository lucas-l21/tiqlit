import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('../node_modules/tesseract.js/package.json', import.meta.url), 'utf8'));

/** La versión va en la ruta para poder guardar los archivos en caché sin fecha de caducidad. */
export const OCR_PATH = `/ocr/${version}`;
