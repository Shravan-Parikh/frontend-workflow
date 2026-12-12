import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Mock data (MSW) is on in `dev` and in `demo` builds (`npm run build:demo`), set by
// VITE_MOCK in .env.development / .env.demo. A plain `npm run build` ships without mocks.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  server: { port: 5199, strictPort: true },
  preview: { port: 5199, strictPort: true },
  build: {
    target: ['chrome111', 'edge111', 'firefox128', 'safari16.4'],
    sourcemap: false,
    // Pages are lazy per route (router.tsx). Vendor code goes in a few stable chunks so no single
    // file passes 500 kB and a page change doesn't bust the cached libraries (run 3 shipped 710 kB).
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'vendor-react';
          if (/[\\/](react-router|react-router-dom)[\\/]/.test(id)) return 'vendor-router';
          if (/[\\/](react-hook-form|@hookform|zod)[\\/]/.test(id)) return 'vendor-forms';
          if (/[\\/]@tanstack[\\/]/.test(id)) return 'vendor-query';
          if (/[\\/](@radix-ui|@floating-ui|lucide-react)[\\/]/.test(id)) return 'vendor-ui';
          return undefined; // the rest (msw included) stays with whatever imports it
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
