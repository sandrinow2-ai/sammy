import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    allowedHosts: true,
  },
  optimizeDeps: {
    // 3 MB TopoJSON: serve it as a lazily-fetched JSON module instead of pre-bundling
    exclude: ['world-atlas'],
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 6000,
  },
});
