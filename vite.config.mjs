import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  build: { outDir: 'dist', emptyOutDir: true, target: 'chrome140', chunkSizeWarningLimit: 700, minify: 'oxc', modulePreload: false, assetsInlineLimit: 0 }
});
