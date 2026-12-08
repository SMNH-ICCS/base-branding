import { defineConfig } from 'vite';
import settings from './app/js/settings.js';

export function brandingBaseUrl(isDevelopment = false) {
  const defaultUrl = isDevelopment ? 'http://localhost:3333' : settings.baseFooterUrl;
  return (process.env.BASE_BRANDING_URL || defaultUrl).replace(/\/+$/, '');
}

// Atlas applications load the banner as a fragment from a separate origin.
// Use one classic script so consuming pages do not need to load Vite modules.
export default defineConfig({
  base: `${brandingBaseUrl()}/`,
  build: {
    emptyOutDir: false,
    lib: {
      entry: 'app/js/init.js',
      name: 'ICCSBranding',
      formats: ['iife'],
      fileName: () => 'js/iccs.js',
    },
  },
});
