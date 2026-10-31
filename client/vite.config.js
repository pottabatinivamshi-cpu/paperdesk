import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const api = process.env.API_URL || 'http://localhost:4000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    fs: { allow: ['..'] }, // shared/sync.js lives next to client/
    proxy: {
      '/api': { target: api, ws: true }, // ws: live editing
      '/uploads': api,
    },
  },
});
