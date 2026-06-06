# GLB Shrink — 3D Model Compressor

A web-based tool for compressing **GLB** (binary glTF) 3D models. Upload a model,
tune the compression with a single quality slider (or dive into advanced
controls), preview the result in a live 3D viewer, and download a dramatically
smaller file — without losing usability on the web.

Built with **React 19**, **Three.js**, **glTF-Transform**, and a **Hono** server
running on Node.js.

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
- **Real-time progress** streamed over Server-Sent Events (SSE): `reading →
  simplify → textures → encoding`.
- **Before/after stats**: file size, triangle count, vertices, textures, and
  bounding box, computed by inspecting both the source and the output.
- **Result caching** — identical file + config combinations return instantly
  from an in-memory cache.
- **Multi-model workflow** — load several models and switch between them.
- **Light / dark theme.**

---

## How compression works

The server runs each uploaded model through a deterministic
[glTF-Transform](https://gltf-transform.dev/) pipeline ([server/compress.mjs](server/compress.mjs)):

1. **Reset** — strips any existing Draco / meshopt / quantization extensions so
   the model starts from clean geometry.
2. **Geometry cleanup + simplification** — `weld`, mesh `simplify` (via
   `meshoptimizer`), `dedup`, `prune`, and optional `flatten` / `join`.
   Smooth normals are optionally re-baked to hide seams left by simplification.
3. **Texture compression** — re-encodes and resizes textures with
   [`sharp`](https://sharp.pixelplumbing.com/) to **WebP / JPEG / PNG / AVIF**,
   or to **KTX2 / Basis Universal** GPU textures via the external `toktx` binary
   ([server/ktx2.mjs](server/ktx2.mjs)) when available.
4. **Final cleanup + mesh compression** — applies one of:
   - **Draco** (edgebreaker, default)
   - **Meshopt** (quantize + meshopt encode)
   - **Quantize** only
   - **None**

The single quality slider maps to base geometry/texture targets via linear
interpolation between presets ([server/presets.mjs](server/presets.mjs)), while the
full `config` object lets the UI override any individual parameter.

---

## Tech stack

| Layer       | Technology |
|-------------|------------|
| Frontend    | React 19, TypeScript, Vite 8, Tailwind CSS 4, shadcn/ui, Three.js |
| Server      | Hono on `@hono/node-server` |
| 3D pipeline | `@gltf-transform/core`, `/extensions`, `/functions` |
| Mesh        | `meshoptimizer`, `draco3dgltf` |
| Textures    | `sharp`, optional `toktx` (KTX-Software) for KTX2/Basis |

In **development**, the Hono API is mounted *inside* the Vite dev server (handling
only `/api/*`) so the frontend and API share a single origin
([vite.config.ts](vite.config.ts)). In **production**, [server/index.mjs](server/index.mjs)
serves the built static frontend from `dist/` with SPA fallback and exposes the
same API.

---

## Getting started

### Prerequisites

- **Node.js 20+**
- *(Optional)* [`toktx`](https://github.com/KhronosGroup/KTX-Software) on your
  `PATH` for KTX2 / Basis Universal texture encoding.

### Install

```bash
npm install
```

### Development

```bash
npm run dev
```

This starts Vite with the Hono API mounted at `/api`. Open the printed local URL.

### Production build + serve

```bash
npm run build      # tsc + vite build → dist/
npm run start      # node server/index.mjs  (defaults to http://localhost:3847)
```

Or build and serve in one step:

```bash
npm run preview
```

Set the port with the `PORT` environment variable.

---

## API

Base path: `/api`

| Method | Endpoint    | Description |
|--------|-------------|-------------|
| `GET`  | `/health`   | Health check. |
| `GET`  | `/presets`  | Available presets, texture formats, KTX2 modes/availability, mesh methods. |
| `POST` | `/inspect`  | Inspect an uploaded GLB — returns mesh count, verts, tris, bbox, textures, extensions. |
| `POST` | `/compress` | Compress a GLB. Returns JSON, or streams SSE progress when `stream=1` (or `Accept: text/event-stream`). |

`POST /compress` accepts `multipart/form-data` with:

- `file` — the `.glb` file (max **200 MB**).
- `config` — JSON string of the full compression config, **or** `quality` — a
  number `0–100` for the simple path.

The response includes the output `fileName`, `sourceSize`, `outputSize`,
`cached` flag, resolved `config`, before/after `stats`, and the compressed model
as base64 `data`.

---

## Project structure

```
server/
  app.mjs        Hono routes (/inspect, /compress, /presets) + SSE streaming
  index.mjs      Production entry — serves dist/ + API
  compress.mjs   The glTF-Transform compression pipeline
  presets.mjs    Quality-slider → config mapping, defaults, validation
  inspect.mjs    Reads a GLB and reports mesh/texture/bbox stats
  ktx2.mjs       KTX2/Basis encoding via the external toktx binary
  cache.mjs      In-memory result cache
  hashKey.mjs    Cache key from file buffer + config
src/
  App.tsx        Main app — upload, model list, viewer, settings, download
  lib/           compress (config + SSE client), model, model-viewer, utils
  components/     Viewer, CompressSettings, CompressSummary, ModelList, ui/*
```

---

## License

Author: tomyoktavian
