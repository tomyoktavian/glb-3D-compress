// ── Types (mirror server/presets.mjs config schema) ──
export type MeshMethod = 'draco' | 'meshopt' | 'quantize' | 'none'
export type TextureFormat = 'webp' | 'avif' | 'jpeg' | 'png' | 'ktx2'
export type KTX2Mode = 'uastc' | 'etc1s'

export interface CompressConfig {
  quality: number
  mesh: {
    method: MeshMethod
    draco: { position: number; normal: number; texcoord: number; color: number; generic: number }
  }
  simplify: { enabled: boolean; ratio: number; error: number; lockBorder: boolean }
  texture: {
    enabled: boolean
    format: TextureFormat
    quality: number
    maxSize: number
    ktx2: { mode: KTX2Mode; quality: number }
  }
  cleanup: {
    weld: boolean
    prune: boolean
    dedup: boolean
    flatten: boolean
    join: boolean
    recomputeNormals: boolean
  }
}

export interface CompressResult {
  fileName: string
  sourceSize: number
  outputSize: number
  stats: { tris: number; sourceTris: number }
  data: string
}

// ── Quality slider → base targets (mirrors server presets.mjs) ──
const SMALLEST = { ratio: 0.004, error: 0.02, edge: 256 }
const BALANCED = { ratio: 0.008, error: 0.02, edge: 384 }
const SHARPEST = { ratio: 0.035, error: 0.01, edge: 512 }

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const round3 = (n: number) => Math.round(n * 1000) / 1000

export function baseFromQuality(q: number) {
  const t = q / 100
  const [from, to, k] = t <= 0.5 ? [SMALLEST, BALANCED, t * 2] : [BALANCED, SHARPEST, (t - 0.5) * 2]
  return {
    ratio: round3(lerp(from.ratio, to.ratio, k)),
    error: round3(lerp(from.error, to.error, k)),
    edge: Math.round(lerp(from.edge, to.edge, k)),
  }
}

export function makeConfig(quality: number): CompressConfig {
  const base = baseFromQuality(quality)
  return {
    quality,
    mesh: { method: 'draco', draco: { position: 14, normal: 10, texcoord: 12, color: 8, generic: 12 } },
    simplify: { enabled: true, ratio: base.ratio, error: base.error, lockBorder: false },
    texture: { enabled: true, format: 'webp', quality: 75, maxSize: base.edge, ktx2: { mode: 'etc1s', quality: 128 } },
    cleanup: { weld: true, prune: true, dedup: true, flatten: false, join: false, recomputeNormals: true },
  }
}

export function hintForQuality(q: number): string {
  if (q <= 20) return 'Tiny file — best for background props you barely notice.'
  if (q <= 40) return 'Small file — good for distant scene objects.'
  if (q <= 60) return 'Balanced — the sweet spot for most projects.'
  if (q <= 80) return 'More detail — edges and textures stay sharper.'
  return 'Maximum detail — for close-up viewing, larger file size.'
}

export const PRESETS = [
  { quality: 0, icon: '📦', label: 'Smallest', hint: 'Far away' },
  { quality: 50, icon: '⚖️', label: 'Balanced', hint: 'Most projects' },
  { quality: 100, icon: '✨', label: 'Sharpest', hint: 'Close-up' },
]

export const STAGE_LABELS: Record<string, string> = {
  reading: 'Reading…',
  simplify: 'Simplifying…',
  textures: 'Textures…',
  encoding: 'Encoding…',
  cached: 'From cache…',
}

// ── Formatting ──
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
export function formatTris(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M tris`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k tris`
  return `${n} tris`
}
export function savingsPercent(before: number, after: number): string {
  if (before <= 0) return '0%'
  return `−${(((before - after) / before) * 100).toFixed(0)}% smaller`
}

// ── SSE parsing ──
interface SSEFrame {
  event: string
  data: string
}
function parseSSEFrame(frame: string): SSEFrame | null {
  let event = 'message'
  const dataLines: string[] = []
  for (const line of frame.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim()
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''))
  }
  if (!dataLines.length) return null
  return { event, data: dataLines.join('\n') }
}
export async function readCompressSSE(
  body: ReadableStream<Uint8Array>,
  onProgress: (stage: string) => void,
): Promise<CompressResult> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  let result: CompressResult | null = null
  let errMsg: string | null = null
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    let idx: number
    while ((idx = buf.indexOf('\n\n')) !== -1) {
      const frame = parseSSEFrame(buf.slice(0, idx))
      buf = buf.slice(idx + 2)
      if (!frame) continue
      if (frame.event === 'progress') onProgress(frame.data)
      else if (frame.event === 'result') result = JSON.parse(frame.data)
      else if (frame.event === 'error') errMsg = frame.data
    }
  }
  if (errMsg) throw new Error(errMsg)
  if (!result) throw new Error('No result received')
  return result
}
