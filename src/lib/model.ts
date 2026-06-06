export interface ResultInfo {
  sourceSize: number
  outputSize: number
  sourceTris: number
  finalTris: number
}

/** One uploaded GLB and everything derived from it. */
export interface ModelEntry {
  id: string
  file: File
  /** Object URL for the source .glb (revoke on remove). */
  srcUrl: string
  srcInfo: { fileSize: number; tris: number } | null
  /** Object URL for the compressed output, once available. */
  outUrl: string | null
  outName: string
  result: ResultInfo | null
}
