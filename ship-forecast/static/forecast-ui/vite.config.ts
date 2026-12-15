import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// Forge serves Custom UI from a sub-path, so assets must use relative URLs.
export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      // The forecast engine lives in the Forge app's src/ so resolvers and UI share it.
      '@engine': fileURLToPath(new URL('../../src/engine', import.meta.url)),
    },
  },
  build: { outDir: 'dist', emptyOutDir: true },
});
