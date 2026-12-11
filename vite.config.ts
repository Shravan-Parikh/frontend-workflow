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
  build: { target: ['chrome111', 'edge111', 'firefox128', 'safari16.4'], sourcemap: false },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
