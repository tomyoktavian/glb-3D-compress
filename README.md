# GLB Shrink — 3D Model Compressor

A **100% client-side** tool for compressing **GLB** (binary glTF) 3D models.
Upload a model, tune the compression with a single quality slider (or dive into
advanced controls), preview the result in a live 3D viewer, and download a
dramatically smaller file — without losing usability on the web.

All compression runs **entirely in the browser** via WebAssembly — there is no
server, no upload size limit, and nothing leaves your machine. The app is fully
static and deploys to any static host (e.g. Vercel).

Built with **React 19**, **Three.js**, and **glTF-Transform**.

---

## Features

- **Drag-and-drop GLB upload** with a 200 MB per-file limit.
- **One-slider quality control** (0–100) that smoothly interpolates between three
  tuned presets:
  - **Smallest file** — for distant or tiny on-screen props.
  - **Balanced** — the recommended sweet spot for most projects.
  - **Sharpest look** — for close-up or hero objects.
- **Advanced settings** to override every knob: mesh compression method, Draco
  quantization bits, mesh simplification ratio/error, texture format/size/quality,
  and geometry cleanup steps.
- **Live 3D preview** of the compressed model (Three.js viewer) so you can verify
  quality before downloading.
- **Real-time progress**: `reading → simplify → textures → encoding`.
- **Before/after stats**: file size, triangle count, vertices, textures, and
  bounding box, computed by inspecting both the source and the output.
- **Multi-model workflow** — load several models and switch between them.
- **Light / dark theme.**

---

## How compression works

Every model runs through a deterministic
[glTF-Transform](https://gltf-transform.dev/) pipeline in the browser
([src/lib/glb-pipeline.ts](src/lib/glb-pipeline.ts)):

1. **Reset** — strips any existing Draco / meshopt / quantization extensions so
   the model starts from clean geometry.
2. **Geometry cleanup + simplification** — `weld`, mesh `simplify` (via
   `meshoptimizer`), `dedup`, `prune`, and optional `flatten` / `join`.
   Smooth normals are optionally re-baked to hide seams left by simplification.
3. **Texture compression** — re-encodes and resizes textures to
   **WebP / JPEG / PNG / AVIF** with the WASM codecs in
   [`@jsquash`](https://github.com/jamsinclair/jSquash) (libwebp / mozjpeg),
   or to **KTX2 / Basis Universal** GPU textures via the
   [`ktx2-encoder`](https://www.npmjs.com/package/ktx2-encoder) WASM encoder.
4. **Final cleanup + mesh compression** — applies one of:
   - **Draco** (edgebreaker, default)
   - **Meshopt** (quantize + meshopt encode)
   - **Quantize** only
   - **None**

Geometry uses the **same WASM** (`draco3dgltf`, `meshoptimizer`) the previous
Node server used, so Draco/meshopt output is byte-identical. Texture codecs run
as WebAssembly in place of the former native `sharp` and `toktx` binaries.

The single quality slider maps to base geometry/texture targets via linear
interpolation between presets ([src/lib/compress.ts](src/lib/compress.ts)), while
the full `config` object lets the UI override any individual parameter.

---

## Tech stack

| Layer       | Technology |
|-------------|------------|
| App         | React 19, TypeScript, Vite 8, Tailwind CSS 4, shadcn/ui, Three.js |
| 3D pipeline | `@gltf-transform/core`, `/extensions`, `/functions` |
| Mesh        | `meshoptimizer`, `draco3dgltf` (WASM) |
| Textures    | `@jsquash/*` (WebP/JPEG/PNG/AVIF), `ktx2-encoder` (KTX2/Basis) |

Everything runs in the browser — there is no backend.

---

## Getting started

### Prerequisites

- **Node.js 20+** (for building only)

### Install

```bash
npm install
npm run copy:assets   # vendor the Basis transcoder + encoder into public/
```

### Development

```bash
npm run dev
```

Open the printed local URL.

### Production build

```bash
npm run build     # tsc + vite build → dist/  (static, deploy anywhere)
npm run preview   # preview the production build locally
```

### Deploy to Vercel

The repo ships a [vercel.json](vercel.json) (static build + SPA fallback). Import
the project on Vercel — it builds with `npm run build` and serves `dist/`. No
serverless functions or environment variables are required.

---

## Project structure

```
src/
  App.tsx            Main app — upload, model list, viewer, settings, download
  lib/
    glb-pipeline.ts  The in-browser glTF-Transform compression + inspect pipeline
    compress.ts      Config schema, quality-slider mapping, formatters
    model.ts         Per-model state types
    model-viewer.ts  Three.js viewer (Draco + KTX2 loaders)
  components/         Viewer, CompressSettings, CompressSummary, ModelList, ui/*
scripts/
  copy-assets.mjs    Copies Basis transcoder (viewer) + encoder (pipeline) to public/
public/
  draco/             Draco loader assets for the viewer
  basis/             Basis transcoder (KTX2 decode in the viewer)
  basis-encoder/     Basis encoder (KTX2 encode in the pipeline)
```

---

## License

Author: tomyoktavian
