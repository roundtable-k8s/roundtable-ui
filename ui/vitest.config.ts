import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  plugins: [react()],
  test: {
    globalSetup: './src/test/global-setup.ts',
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    css: true,
    // Coverage instrumentation and the in-suite lint run make workers slower than the 5s default.
    testTimeout: 15_000,
    coverage: {
      enabled: true,
      reportOnFailure: true,
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.stories.{ts,tsx}', 'src/**/*.test.{ts,tsx}', 'src/test/**', 'src/**/__fixtures__/**', 'src/**/*.d.ts'],
      reporter: ['text-summary', 'json-summary', 'html'],
      // Measured 95.44 lines, 93.27 statements, 90.65 functions, 86.5 branches, rounded down to 5.
      thresholds: { lines: 95, statements: 90, functions: 90, branches: 85 },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
    conditions: ['development'],
  },
  define: {
    'process.env.NODE_ENV': JSON.stringify('test'),
  },
})
