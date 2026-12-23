import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const apiPort = process.env.AGENT_GARDEN_PORT || '4317';
const proxy = {
  '/api': `http://127.0.0.1:${apiPort}`,
  '/assets': `http://127.0.0.1:${apiPort}`,
  '/mods': `http://127.0.0.1:${apiPort}`,
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist/web',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    assetsDir: 'app',
  },
  server: {
    port: 5173,
    strictPort: false,
    proxy,
  },
  preview: {
    port: 4173,
    proxy,
  },
});
