/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { mockApi } from './vite-mock-api';

// The SPA is served from the same CloudFront origin that forwards `/api/*` to the
// HTTP API, so there is no dev proxy/base-URL config to set here. Fetches use the
// relative path `/api/callers` (see src/api.ts). The dev-only `mockApi` plugin
// answers that path locally so the cards populate without a backend.
export default defineConfig({
  plugins: [react(), mockApi()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['@testing-library/jest-dom/vitest'],
  },
});
