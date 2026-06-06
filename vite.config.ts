import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'

const emptyModule = path.resolve(import.meta.dirname, './src/lib/empty-module.ts')

// https://vite.dev/config/
// Fully client-side build — all compression runs in the browser (WASM), so
// there is no server. Output is static and deploys to any static host (Vercel).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
      // The draco3dgltf glue references `fs`/`path` only in its Node branch,
      // which never runs in the browser. Stub them so the browser build resolves.
      fs: emptyModule,
      path: emptyModule,
      'node:fs': emptyModule,
      'node:path': emptyModule,
    },
  },
  optimizeDeps: {
    // These ship WASM + dynamic imports; let Vite handle them unbundled.
    exclude: ['@jsquash/webp', '@jsquash/jpeg', '@jsquash/png', '@jsquash/avif'],
  },
  build: { outDir: 'dist' },
})
