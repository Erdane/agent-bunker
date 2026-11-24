import { defineConfig } from 'vite';

// Dev: Vite on :5173 proxies the API and the WebSocket to the Node server on :3030.
// Build: dist/ is served by the Node server itself (one port, one process).
const target = `http://127.0.0.1:${process.env.PORT ?? 3030}`;

export default defineConfig({
  build: { outDir: 'dist', assetsDir: '_app', emptyOutDir: true },
  server: {
    port: 5173,
    proxy: {
      '/api': target,
      '/ws': { target, ws: true },
    },
  },
});
