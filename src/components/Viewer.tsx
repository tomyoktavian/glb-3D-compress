import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { useTheme } from 'next-themes'

import { ModelViewer, VIEWER_BG, type CameraState } from '@/lib/model-viewer'

export interface ViewerHandle {
  loadUrl: (url: string) => Promise<void>
  clear: () => void
  setAutoRotate: (on: boolean) => void
  setChangeHandler: (cb: (() => void) | null) => void
  getCameraState: () => CameraState | null
  applyCameraState: (s: CameraState) => void
}

export interface ViewerProps {
  tag: string
  accent: string
  stat: string
  empty: string
  showEmpty: boolean
}

export const Viewer = forwardRef<ViewerHandle, ViewerProps>(function Viewer(props, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const viewerRef = useRef<ModelViewer | null>(null)
  const { resolvedTheme } = useTheme()

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const bg = resolvedTheme === 'light' ? VIEWER_BG.light : VIEWER_BG.dark
    const viewer = new ModelViewer(canvas, bg)
    viewerRef.current = viewer

    const resize = () => {
      const parent = canvas.parentElement
      if (parent) viewer.resize(parent.clientWidth, parent.clientHeight)
    }
    resize()
    const ro = new ResizeObserver(resize)
    if (canvas.parentElement) ro.observe(canvas.parentElement)

    return () => {
      ro.disconnect()
      viewer.dispose()
      viewerRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    viewerRef.current?.setBackground(resolvedTheme === 'light' ? VIEWER_BG.light : VIEWER_BG.dark)
  }, [resolvedTheme])

  useImperativeHandle(ref, () => ({
    loadUrl: (url: string) => viewerRef.current?.loadUrl(url) ?? Promise.resolve(),
    clear: () => viewerRef.current?.clear(),
    setAutoRotate: (on: boolean) => viewerRef.current?.setAutoRotate(on),
    setChangeHandler: (cb: (() => void) | null) => viewerRef.current?.setChangeHandler(cb),
    getCameraState: () => viewerRef.current?.getCameraState() ?? null,
    applyCameraState: (s: CameraState) => viewerRef.current?.applyCameraState(s),
  }))

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="pointer-events-none absolute inset-x-4 top-16 z-10 flex items-center justify-between lg:top-4">
        <span
          className="rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider"
          style={{ color: props.accent, borderColor: props.accent, background: `${props.accent}22` }}
        >
          {props.tag}
        </span>
        <span className="rounded-md bg-black/45 px-2 py-0.5 font-mono text-[11px] text-white/90 backdrop-blur">
          {props.stat}
        </span>
      </div>
      <canvas ref={canvasRef} className="block h-full w-full touch-none" />
      {props.showEmpty && (
        <div className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">
          {props.empty}
        </div>
      )}
    </div>
  )
})
