import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Bundle the renderer to static assets loaded over file:// by Electron. `base:
// './'` keeps asset URLs relative so they resolve under the strict CSP.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'renderer-dist',
    emptyOutDir: true,
  },
});
