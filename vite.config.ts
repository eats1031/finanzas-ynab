/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  // Rutas relativas: funciona en GitHub Pages bajo /<repo>/ sin configuración extra.
  base: './',
  plugins: [react(), tailwindcss()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.{ts,tsx}'],
    coverage: {
      include: ['src/domain/**', 'src/data/**', 'src/application/**'],
      exclude: ['**/*.test.ts'],
      thresholds: { 'src/domain/**': { lines: 90, functions: 90, branches: 85 } },
    },
  },
});
