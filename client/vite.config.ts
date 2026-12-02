
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],

  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },

  server: {
    port: 5173,

    // Allow Cloudflare Quick Tunnel hostnames
    allowedHosts: ['.trycloudflare.com'],

    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },

      '/avatars': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },

      '/socket.io': {
        target: 'http://localhost:3000',
        ws: true,
        changeOrigin: true,

        configure: (proxy) => {
          const ignore = (err: NodeJS.ErrnoException) =>
            err?.code === 'EPIPE' || err?.code === 'ECONNRESET';

          proxy.on('error', (err) => {
            if (!ignore(err as NodeJS.ErrnoException)) {
              console.error('[socket.io proxy]', err);
            }
          });

          proxy.on('proxyReqWs', (_proxyReq, _req, socket) => {
            socket.on('error', (err) => {
              if (!ignore(err as NodeJS.ErrnoException)) {
                console.error('[socket.io proxy]', err);
              }
            });
          });
        },
      },
    },
  },
});
