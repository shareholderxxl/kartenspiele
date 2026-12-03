import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: '/romme/',
  server: {
    port: 5177,
    proxy: {
      '/api': 'http://localhost:8123',
      '/regeln-pdf': 'http://localhost:8123',
      '/ws': { target: 'ws://localhost:8123', ws: true },
    },
  },
});
