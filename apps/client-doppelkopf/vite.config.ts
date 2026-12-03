import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: '/doppelkopf/',
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8123',
      '/regeln-pdf': 'http://localhost:8123',
      '/ws': { target: 'ws://localhost:8123', ws: true },
    },
  },
});
