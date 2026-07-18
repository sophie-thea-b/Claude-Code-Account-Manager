import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Under `vite dev` the page needs a looser CSP than the shipped one: React
// fast-refresh injects an inline script and HMR connects over a websocket.
// Applies to `serve` only; builds keep the strict CSP from index.html.
const DEV_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
  "connect-src 'self' ws://localhost:* ws://127.0.0.1:*;";

function devCsp(): Plugin {
  return {
    name: 'dev-csp',
    apply: 'serve',
    transformIndexHtml(html) {
      return html.replace(/content="default-src[^"]*"/, `content="${DEV_CSP}"`);
    },
  };
}

// Bundle the renderer to static assets loaded over file:// by Electron. `base:
// './'` keeps asset URLs relative so they resolve under the strict CSP.
export default defineConfig({
  base: './',
  plugins: [react(), devCsp()],
  build: {
    outDir: 'renderer-dist',
    emptyOutDir: true,
  },
});
