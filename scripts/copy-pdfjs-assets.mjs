// Copy pdf.js runtime assets (CMaps, standard fonts, wasm decoders, ICC profiles)
// into the renderer's public folder so they are served locally (no CDN).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = path.join(root, 'node_modules', 'pdfjs-dist')
const dst = path.join(root, 'src', 'renderer', 'public', 'pdfjs')
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  fs.cpSync(path.join(src, dir), path.join(dst, dir), { recursive: true })
}
console.log('pdf.js assets copied to', path.relative(root, dst))
