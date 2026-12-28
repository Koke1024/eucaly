import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  plugins: [{ name: 'tauri-csp', transformIndexHtml: html => html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*\/>/, '') }],
  build: { outDir: 'dist/tauri-renderer', emptyOutDir: true, target: 'safari15' },
  server: { host: '127.0.0.1', port: 5174, strictPort: true }
});
