// Vendors runtime WASM assets into public/ so the static build can serve them:
//   • Basis transcoder  → decoding KTX2 textures in the three.js viewer
//   • Basis encoder      → encoding KTX2 textures in the browser pipeline
import { mkdirSync, copyFileSync } from 'node:fs'

const jobs = [
  {
    from: 'node_modules/three/examples/jsm/libs/basis/',
    to: 'public/basis/',
    files: ['basis_transcoder.js', 'basis_transcoder.wasm'],
  },
  {
    from: 'node_modules/ktx2-encoder/dist/basis/',
    to: 'public/basis-encoder/',
    files: ['basis_encoder.js', 'basis_encoder.wasm'],
  },
]

for (const { from, to, files } of jobs) {
  mkdirSync(to, { recursive: true })
  for (const f of files) copyFileSync(from + f, to + f)
}
console.log('assets copied')
