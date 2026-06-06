// ── Browser GLB compression pipeline ──
//
// A faithful port of the former Node server (server/compress.mjs + inspect.mjs)
// to run entirely in the browser. Geometry uses the SAME WASM as the server
// (draco3dgltf + meshoptimizer), so Draco/meshopt output is byte-identical.
// Textures are re-encoded with WASM codecs (@jsquash) and KTX2 via the Basis
// Universal WASM encoder — replacing the native `sharp` and `toktx` binaries,
// which cannot run in a browser. Compression parameters mirror the server.

import { WebIO, type Document, type Transform } from '@gltf-transform/core'
import {
  KHRDracoMeshCompression,
  KHRMeshQuantization,
  ALL_EXTENSIONS,
} from '@gltf-transform/extensions'
import {
  weld,
  simplify,
  prune,
  dedup,
  draco,
  meshopt,
  quantize,
  flatten,
  join,
} from '@gltf-transform/functions'
import { MeshoptSimplifier, MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import draco3d from 'draco3dgltf'
import { ktx2 } from 'ktx2-encoder/gltf-transform'

import encodeWebp from '@jsquash/webp/encode'
import encodeJpeg from '@jsquash/jpeg/encode'
import encodePng from '@jsquash/png/encode'
import encodeAvif from '@jsquash/avif/encode'

// Draco WASM served as bundler assets (same binaries as the server).
import dracoEncoderWasm from 'draco3dgltf/draco_encoder.wasm?url'
import dracoDecoderWasm from 'draco3dgltf/draco_decoder_gltf.wasm?url'

import type { CompressConfig, TextureFormat } from './compress'

// Basis Universal browser encoder (ESM glue + WASM), vendored into public/ by
// the `copy:assets` script — ktx2-encoder's exports map blocks deep imports.
const basisEncoderWasm = '/basis-encoder/basis_encoder.wasm'

// ktx2-encoder loads its glue via dynamic import(). Importing a public/ path
// directly works in production but not in Vite dev (it rewrites the request),
// so we fetch the glue and import it from a Blob URL — robust in both.
let basisJsUrlPromise: Promise<string> | null = null
function getBasisEncoderJsUrl(): Promise<string> {
  if (!basisJsUrlPromise) {
    basisJsUrlPromise = fetch('/basis-encoder/basis_encoder.js')
      .then((r) => r.text())
      .then((src) => URL.createObjectURL(new Blob([src], { type: 'text/javascript' })))
  }
  return basisJsUrlPromise
}

export interface InspectResult {
  fileName: string
  fileSize: number
  meshCount: number
  verts: number
  tris: number
  bbox: { min: number[]; max: number[]; size: number[] }
  textures: { name: string; mimeType: string; bytes: number }[]
  extensions: string[]
}

export interface PipelineResult {
  fileName: string
  sourceSize: number
  outputSize: number
  stats: { meshCount: number; verts: number; tris: number; sourceTris: number; finalTris: number }
  bytes: Uint8Array
}

type Stage = (stage: string) => void

// ── Shared IO, initialised once (mirrors server getIO) ──
let ioPromise: Promise<WebIO> | null = null

async function getIO(): Promise<WebIO> {
  if (!ioPromise) {
    ioPromise = (async () => {
      await MeshoptDecoder.ready
      await MeshoptEncoder.ready
      await MeshoptSimplifier.ready
      return new WebIO()
        .registerExtensions(ALL_EXTENSIONS)
        .registerDependencies({
          'draco3d.decoder': await draco3d.createDecoderModule({
            locateFile: () => dracoDecoderWasm,
          }),
          'draco3d.encoder': await draco3d.createEncoderModule({
            locateFile: () => dracoEncoderWasm,
          }),
          'meshopt.decoder': MeshoptDecoder,
          'meshopt.encoder': MeshoptEncoder,
        })
    })()
  }
  return ioPromise
}

function countTris(root: ReturnType<Document['getRoot']>): number {
  let tris = 0
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const indices = prim.getIndices()
      if (indices) tris += Math.floor(indices.getCount() / 3)
    }
  }
  return tris
}

function collectStats(root: ReturnType<Document['getRoot']>) {
  let verts = 0
  let tris = 0
  const bbox = {
    min: [Infinity, Infinity, Infinity],
    max: [-Infinity, -Infinity, -Infinity],
  }
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const position = prim.getAttribute('POSITION')
      const indices = prim.getIndices()
      if (position) {
        verts += position.getCount()
        const arr = position.getArray()
        if (arr) {
          for (let i = 0; i < arr.length; i += 3) {
            bbox.min[0] = Math.min(bbox.min[0], arr[i])
            bbox.min[1] = Math.min(bbox.min[1], arr[i + 1])
            bbox.min[2] = Math.min(bbox.min[2], arr[i + 2])
            bbox.max[0] = Math.max(bbox.max[0], arr[i])
            bbox.max[1] = Math.max(bbox.max[1], arr[i + 1])
            bbox.max[2] = Math.max(bbox.max[2], arr[i + 2])
          }
        }
      }
      if (indices) tris += Math.floor(indices.getCount() / 3)
    }
  }
  return { verts, tris, bbox }
}

// Recompute smooth (area-weighted) vertex normals. Simplification + welding can
// leave seams; this hides them. Ported verbatim from the server.
function rebakeSmoothNormals(doc: Document, root: ReturnType<Document['getRoot']>) {
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const position = prim.getAttribute('POSITION')
      const indices = prim.getIndices()
      if (!position || !indices) continue

      const posArr = position.getArray()
      const idxArr = indices.getArray()
      if (!posArr || !idxArr) continue

      const vCount = position.getCount()
      const normals = new Float32Array(vCount * 3)

      for (let t = 0; t < idxArr.length; t += 3) {
        const a = idxArr[t]
        const b = idxArr[t + 1]
        const c = idxArr[t + 2]

        const ax = posArr[a * 3], ay = posArr[a * 3 + 1], az = posArr[a * 3 + 2]
        const bx = posArr[b * 3], by = posArr[b * 3 + 1], bz = posArr[b * 3 + 2]
        const cx = posArr[c * 3], cy = posArr[c * 3 + 1], cz = posArr[c * 3 + 2]

        const abx = bx - ax, aby = by - ay, abz = bz - az
        const acx = cx - ax, acy = cy - ay, acz = cz - az

        const nx = aby * acz - abz * acy
        const ny = abz * acx - abx * acz
        const nz = abx * acy - aby * acx

        normals[a * 3] += nx; normals[a * 3 + 1] += ny; normals[a * 3 + 2] += nz
        normals[b * 3] += nx; normals[b * 3 + 1] += ny; normals[b * 3 + 2] += nz
        normals[c * 3] += nx; normals[c * 3 + 1] += ny; normals[c * 3 + 2] += nz
      }

      for (let i = 0; i < vCount; i++) {
        const nx = normals[i * 3]
        const ny = normals[i * 3 + 1]
        const nz = normals[i * 3 + 2]
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz)
        if (len > 1e-8) {
          normals[i * 3] = nx / len
          normals[i * 3 + 1] = ny / len
          normals[i * 3 + 2] = nz / len
        } else {
          normals[i * 3] = 0
          normals[i * 3 + 1] = 1
          normals[i * 3 + 2] = 0
        }
      }

      const existingNormal = prim.getAttribute('NORMAL')
      if (existingNormal) {
        existingNormal.setArray(normals).setType('VEC3').setNormalized(false)
      } else {
        const accessor = doc.createAccessor().setArray(normals).setType('VEC3')
        prim.setAttribute('NORMAL', accessor)
      }
    }
  }
}

// ── Image helpers (browser equivalents of sharp resize + encode) ──

const DECODABLE = new Set(['image/png', 'image/jpeg', 'image/webp'])

// Draw `bytes` scaled into a w×h canvas and return RGBA ImageData. `fit`
// matches sharp: 'inside' preserves aspect (downscale only), 'fill' stretches.
async function rasterize(
  bytes: Uint8Array,
  mime: string,
  targetW: number,
  targetH: number,
  fit: 'inside' | 'fill',
): Promise<ImageData> {
  const blob = new Blob([bytes as BlobPart], { type: mime })
  const bitmap = await createImageBitmap(blob)
  let w = targetW
  let h = targetH
  if (fit === 'inside') {
    const scale = Math.min(1, targetW / bitmap.width, targetH / bitmap.height)
    w = Math.max(1, Math.round(bitmap.width * scale))
    h = Math.max(1, Math.round(bitmap.height * scale))
  }
  const canvas = new OffscreenCanvas(w, h)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bitmap, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h)
  bitmap.close()
  return data
}

const MIME_BY_FORMAT: Record<Exclude<TextureFormat, 'ktx2'>, string> = {
  webp: 'image/webp',
  jpeg: 'image/jpeg',
  png: 'image/png',
  avif: 'image/avif',
}

async function encodeImage(
  data: ImageData,
  format: Exclude<TextureFormat, 'ktx2'>,
  quality: number,
): Promise<Uint8Array> {
  let buf: ArrayBuffer
  switch (format) {
    case 'webp':
      buf = await encodeWebp(data, { quality })
      break
    case 'jpeg':
      buf = await encodeJpeg(data, { quality })
      break
    case 'avif':
      buf = await encodeAvif(data, { quality })
      break
    case 'png':
    default:
      buf = await encodePng(data)
      break
  }
  return new Uint8Array(buf)
}

function floorPOT(n: number): number {
  return Math.max(4, 2 ** Math.floor(Math.log2(n)))
}

// Decode an encoded image to raw RGBA for the Basis encoder. ktx2-encoder's
// default decoder uses WebGL; a 2D canvas avoids that dependency entirely.
async function decodeToRGBA(buffer: Uint8Array): Promise<{ width: number; height: number; data: Uint8Array }> {
  const bitmap = await createImageBitmap(new Blob([buffer as BlobPart]))
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bitmap, 0, 0)
  const { data, width, height } = ctx.getImageData(0, 0, bitmap.width, bitmap.height)
  bitmap.close()
  return { width, height, data: new Uint8Array(data.buffer) }
}

// Texture re-encoding for non-KTX2 formats — mirrors the server's
// textureCompress({ resize: [maxSize, maxSize], quality }) (aspect-preserving).
async function compressTextures(root: ReturnType<Document['getRoot']>, cfg: CompressConfig['texture']) {
  const format = cfg.format as Exclude<TextureFormat, 'ktx2'>
  const mime = MIME_BY_FORMAT[format]
  for (const tex of root.listTextures()) {
    const image = tex.getImage()
    const srcMime = tex.getMimeType()
    if (!image || !DECODABLE.has(srcMime)) continue
    const data = await rasterize(image, srcMime, cfg.maxSize, cfg.maxSize, 'inside')
    const out = await encodeImage(data, format, cfg.quality)
    tex.setImage(out).setMimeType(mime)
  }
}

// Pre-resize textures to a power-of-two square (sharp fit:'fill' in the server)
// so the Basis encoder receives POT input, matching the former toktx path.
async function resizeForKTX2(root: ReturnType<Document['getRoot']>, cfg: CompressConfig['texture']) {
  for (const tex of root.listTextures()) {
    const image = tex.getImage()
    const srcMime = tex.getMimeType()
    if (!image || !DECODABLE.has(srcMime) || srcMime === 'image/ktx2') continue
    const bitmap = await createImageBitmap(new Blob([image as BlobPart], { type: srcMime }))
    const cap = cfg.maxSize
    const w = floorPOT(Math.min(bitmap.width, cap))
    const h = floorPOT(Math.min(bitmap.height, cap))
    bitmap.close()
    const data = await rasterize(image, srcMime, w, h, 'fill')
    const png = await encodePng(data)
    tex.setImage(new Uint8Array(png)).setMimeType('image/png')
  }
}

function meshCompressionTransforms(mesh: CompressConfig['mesh']): Transform[] {
  switch (mesh.method) {
    case 'none':
      return []
    case 'quantize':
      return [
        quantize({
          quantizePosition: mesh.draco.position,
          quantizeNormal: mesh.draco.normal,
          quantizeTexcoord: mesh.draco.texcoord,
          quantizeColor: mesh.draco.color,
          quantizeGeneric: mesh.draco.generic,
        }),
      ]
    case 'meshopt':
      return [
        quantize({
          quantizePosition: mesh.draco.position,
          quantizeNormal: mesh.draco.normal,
          quantizeTexcoord: mesh.draco.texcoord,
          quantizeColor: mesh.draco.color,
          quantizeGeneric: mesh.draco.generic,
        }),
        meshopt({ encoder: MeshoptEncoder, level: 'high' }),
      ]
    case 'draco':
    default:
      return [
        draco({
          method: 'edgebreaker',
          quantizePosition: mesh.draco.position,
          quantizeNormal: mesh.draco.normal,
          quantizeTexcoord: mesh.draco.texcoord,
          quantizeColor: mesh.draco.color,
          quantizeGeneric: mesh.draco.generic,
        }),
      ]
  }
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
}

/** Inspect a GLB without modifying it (mirrors server /inspect). */
export async function inspectGlb(file: File): Promise<InspectResult> {
  const io = await getIO()
  const buffer = new Uint8Array(await file.arrayBuffer())
  const doc = await io.readBinary(buffer)
  const root = doc.getRoot()
  const { verts, tris, bbox } = collectStats(root)

  return {
    fileName: file.name,
    fileSize: buffer.byteLength,
    meshCount: root.listMeshes().length,
    verts,
    tris,
    bbox: {
      min: bbox.min.map((v) => (Number.isFinite(v) ? v : 0)),
      max: bbox.max.map((v) => (Number.isFinite(v) ? v : 0)),
      size: bbox.max.map((v, i) =>
        Number.isFinite(v) && Number.isFinite(bbox.min[i]) ? v - bbox.min[i] : 0,
      ),
    },
    textures: root.listTextures().map((tex) => ({
      name: tex.getName() || '(unnamed)',
      mimeType: tex.getMimeType(),
      bytes: tex.getImage()?.byteLength ?? 0,
    })),
    extensions: root.listExtensionsUsed().map((ext) => ext.extensionName),
  }
}

/** Compress a GLB in the browser (mirrors server /compress). */
export async function compressGlb(
  file: File,
  config: CompressConfig,
  onStage: Stage = () => {},
  signal?: AbortSignal,
): Promise<PipelineResult> {
  const io = await getIO()
  throwIfAborted(signal)

  onStage('reading')
  const sourceSize = file.size
  const doc = await io.readBinary(new Uint8Array(await file.arrayBuffer()))
  const root = doc.getRoot()

  // Drop any existing geometry compression so we start from a clean mesh.
  for (const ext of root.listExtensionsUsed()) {
    if (
      ext.extensionName === KHRDracoMeshCompression.EXTENSION_NAME ||
      ext.extensionName === KHRMeshQuantization.EXTENSION_NAME ||
      ext.extensionName === 'EXT_meshopt_compression'
    ) {
      ext.dispose()
    }
  }

  const sourceTris = countTris(root)

  // ── 1. Geometry cleanup + simplification ──
  throwIfAborted(signal)
  onStage('simplify')
  const stage1: Transform[] = []
  if (config.cleanup.weld) stage1.push(weld())
  if (config.simplify.enabled) {
    stage1.push(
      simplify({
        simplifier: MeshoptSimplifier,
        ratio: config.simplify.ratio,
        error: config.simplify.error,
        lockBorder: config.simplify.lockBorder,
      }),
    )
  }
  if (config.cleanup.dedup) stage1.push(dedup())
  if (config.cleanup.prune) stage1.push(prune({ keepAttributes: false }))
  if (config.cleanup.flatten) stage1.push(flatten())
  if (config.cleanup.join) stage1.push(join())
  if (stage1.length) await doc.transform(...stage1)

  if (config.cleanup.recomputeNormals) rebakeSmoothNormals(doc, root)

  // ── 2. Texture compression ──
  throwIfAborted(signal)
  onStage('textures')
  if (config.texture.enabled && root.listTextures().length) {
    if (config.texture.format === 'ktx2') {
      await resizeForKTX2(root, config.texture)
      const uastc = config.texture.ktx2.mode === 'uastc'
      const jsUrl = await getBasisEncoderJsUrl()
      await doc.transform(
        ktx2({
          jsUrl,
          wasmUrl: basisEncoderWasm,
          imageDecoder: decodeToRGBA,
          isUASTC: uastc,
          isKTX2File: true,
          generateMipmap: true,
          // ETC1S: clevel 2 + qlevel (1..255) — matches former toktx flags.
          compressionLevel: 2,
          qualityLevel: config.texture.ktx2.quality,
          // UASTC: zstd supercompression on, map 1..255 quality → pack flags 0..4.
          needSupercompression: uastc,
          uastcLDRQualityLevel: Math.max(0, Math.min(4, Math.round((config.texture.ktx2.quality / 255) * 4))),
        }),
      )
    } else {
      await compressTextures(root, config.texture)
    }
  }

  // ── 3. Final cleanup + mesh compression ──
  throwIfAborted(signal)
  onStage('encoding')
  const stage3: Transform[] = []
  if (config.cleanup.prune) stage3.push(prune())
  if (config.cleanup.dedup) stage3.push(dedup())
  stage3.push(...meshCompressionTransforms(config.mesh))
  if (stage3.length) await doc.transform(...stage3)

  const output = await io.writeBinary(doc)
  const { verts, tris } = collectStats(root)

  return {
    fileName: file.name.replace(/\.glb$/i, '-shrink.glb'),
    sourceSize,
    outputSize: output.byteLength,
    stats: {
      meshCount: root.listMeshes().length,
      verts,
      tris,
      sourceTris,
      finalTris: tris,
    },
    bytes: output,
  }
}
