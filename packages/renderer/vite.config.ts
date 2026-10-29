import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// One HTML file with every script, style and preset JSON inlined (spec 07, section 7).
// The render host serves dist/index.html from its asset server.
export default defineConfig({
  plugins: [viteSingleFile()],
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    reportCompressedSize: false,
  },
})
