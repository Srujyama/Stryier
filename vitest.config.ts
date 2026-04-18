/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      // @sentry/react is an optional dependency loaded dynamically by
      // ErrorBoundary.tsx. It isn't installed in the test environment, so
      // alias it to a stub that resolves but does nothing.
      '@sentry/react': path.resolve(__dirname, './src/__mocks__/sentry.ts'),
    },
  },
});
