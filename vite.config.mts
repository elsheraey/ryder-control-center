import { defineConfig } from 'vite';

// The page is built into dist/, which server.js serves. File names are fixed (no hashes) and
// dist/ is not emptied between builds, so a rebuild overwrites files in place and the server
// never sees a half-empty folder.
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        entryFileNames: 'assets/app.js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
});
