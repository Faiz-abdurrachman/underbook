import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    // Keep @nymproject/mix-fetch & mix-tunnel untouched by esbuild pre-bundling so inline WASM/Worker URLs stay intact
    exclude: ['@nymproject/mix-fetch', '@nymproject/mix-tunnel'],
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
