import { defineConfig } from 'vite';

// mode "single" menghasilkan satu berkas HTML mandiri (lihat scripts/inline.mjs).
export default defineConfig(({ mode }) => ({
  base: './',
  build: {
    target: 'es2020',
    outDir: mode === 'single' ? 'dist-single' : 'dist',
    assetsInlineLimit: mode === 'single' ? 10_000_000 : 4096,
    modulePreload: { polyfill: false },
    cssCodeSplit: false,
    chunkSizeWarningLimit: 1200,
    copyPublicDir: mode !== 'single'
  }
}));
