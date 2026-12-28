import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { OCR_PATH } from './scripts/ocr-path.ts';

export default defineConfig({
  plugins: [react()],
  define: { __OCR_PATH__: JSON.stringify(OCR_PATH) },
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://localhost:3000' } },
});
