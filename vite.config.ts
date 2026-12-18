import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  root: path.resolve(import.meta.dirname, 'frontend'),
  publicDir: path.resolve(import.meta.dirname, 'frontend/public'),
  css: {
    postcss: path.resolve(import.meta.dirname, 'frontend/postcss.config.js'),
  },
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist/public'),
    emptyOutDir: true,
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
});
