import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import devServer from '@hono/vite-dev-server'
import path from 'node:path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Mount the Hono API inside Vite dev: handle only /api/*, rest falls through.
    devServer({
      entry: 'server/app.mjs',
      exclude: [/^\/(?!api(?:\/|$)).*/],
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  // Native deps must stay external in the dev SSR runtime.
  ssr: {
    external: ['sharp', 'draco3dgltf', 'meshoptimizer'],
  },
  build: { outDir: 'dist' },
})
