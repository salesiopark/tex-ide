import fs from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

// The project may live on a `subst` drive (e.g. Y:\ -> C:\Users\...\OneDrive\...).
// Vite resolves real paths internally, so give it real paths everywhere to avoid
// "not inside project root" / absolute fileName errors.
const root = fs.realpathSync.native(process.cwd())
const r = (...p: string[]): string => resolve(root, ...p)
const shared = { '@shared': r('src/shared') }

export default defineConfig({
  main: {
    root,
    resolve: { alias: shared },
    build: { outDir: r('out/main'), rollupOptions: { input: { index: r('src/main/index.ts') } } }
  },
  preload: {
    root,
    resolve: { alias: shared },
    build: { outDir: r('out/preload'), rollupOptions: { input: { index: r('src/preload/index.ts') } } }
  },
  renderer: {
    root: r('src/renderer'),
    resolve: { alias: { ...shared, '@renderer': r('src/renderer/src') } },
    plugins: [react()],
    worker: { format: 'es' },
    build: { outDir: r('out/renderer'), rollupOptions: { input: { index: r('src/renderer/index.html') } } }
  }
})
