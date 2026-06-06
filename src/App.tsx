import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useTheme } from 'next-themes'
import { toast } from 'sonner'
import { Download, Layers, Link, Moon, Pause, Play, Settings2, Sun, Unlink, Upload } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer'

import { Viewer, type ViewerHandle } from '@/components/Viewer'
import { CompressSettings } from '@/components/CompressSettings'
import { CompressSummary } from '@/components/CompressSummary'
import { ModelList } from '@/components/ModelList'
import {
  formatBytes,
  formatTris,
  makeConfig,
  readCompressSSE,
  STAGE_LABELS,
  type CompressConfig,
} from '@/lib/compress'
import type { ModelEntry } from '@/lib/model'

// ── Round floating action button (translucent glass, matches CompressSummary) ──
function Fab({
  onClick,
  label,
  children,
}: {
  onClick: () => void
  label: string
  children: ReactNode
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      onClick={onClick}
      className="relative size-12 rounded-full border border-border/60 bg-card/70 text-foreground shadow-lg backdrop-blur supports-[backdrop-filter]:bg-card/70 hover:bg-card/90"
    >
      {children}
    </Button>
  )
}

export default function App() {
  const { resolvedTheme, setTheme } = useTheme()
  const [config, setConfig] = useState<CompressConfig>(() => makeConfig(50))
  const [models, setModels] = useState<ModelEntry[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [live, setLive] = useState(false)
  const [busy, setBusy] = useState(false)
  const [stage, setStage] = useState('Compress model')
  const [liveActive, setLiveActive] = useState(false)
  const [ktx2Available, setKtx2Available] = useState(true)
  const [dragOver, setDragOver] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [layersOpen, setLayersOpen] = useState(false)
  const [spin, setSpin] = useState(true)
  const [linked, setLinked] = useState(false)

  const viewerBefore = useRef<ViewerHandle>(null)
  const viewerAfter = useRef<ViewerHandle>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const active = models.find((m) => m.id === activeId) ?? null

  // Refs mirroring latest state for use inside async/stale closures.
  const configRef = useRef(config)
  const modelsRef = useRef(models)
  const activeRef = useRef(active)

  const compressingRef = useRef(false)
  const pendingRef = useRef(false)
  const abortRef = useRef<AbortController | null>(null)

  // Keep latest-value refs in sync (must run before consuming effects below).
  useEffect(() => {
    configRef.current = config
  }, [config])
  useEffect(() => {
    modelsRef.current = models
    activeRef.current = active
  }, [models, active])

  // Detect KTX2 capability; hide option when toktx is missing.
  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/presets')
        if (!res.ok) return
        const data = await res.json()
        setKtx2Available(Boolean(data.ktx2Available))
        if (!data.ktx2Available) {
          setConfig((c) =>
            c.texture.format === 'ktx2' ? { ...c, texture: { ...c.texture, format: 'webp' } } : c,
          )
        }
      } catch {
        /* keep default; KTX2 errors clearly if used */
      }
    })()
  }, [])

  // Revoke all object URLs on unmount.
  useEffect(
    () => () => {
      for (const m of modelsRef.current) {
        URL.revokeObjectURL(m.srcUrl)
        if (m.outUrl) URL.revokeObjectURL(m.outUrl)
      }
    },
    [],
  )

  // Load the active model into the before/after viewers when it changes.
  useEffect(() => {
    const a = activeRef.current
    if (!a) {
      viewerBefore.current?.clear()
      viewerAfter.current?.clear()
      return
    }
    void viewerBefore.current?.loadUrl(a.srcUrl)
    if (a.outUrl) void viewerAfter.current?.loadUrl(a.outUrl)
    else viewerAfter.current?.clear()
  }, [activeId])

  // Start/stop the idle auto-rotation on both viewers.
  useEffect(() => {
    viewerBefore.current?.setAutoRotate(spin)
    viewerAfter.current?.setAutoRotate(spin)
  }, [spin])

  // Linked views: orbiting one viewer drives the other.
  useEffect(() => {
    const before = viewerBefore.current
    const after = viewerAfter.current
    if (!before || !after) return
    if (linked) {
      const beforeState = before.getCameraState()
      if (beforeState) after.applyCameraState(beforeState)
      before.setChangeHandler(() => {
        const s = before.getCameraState()
        if (s) after.applyCameraState(s)
      })
      after.setChangeHandler(() => {
        const s = after.getCameraState()
        if (s) before.applyCameraState(s)
      })
    }
    return () => {
      before.setChangeHandler(null)
      after.setChangeHandler(null)
    }
  }, [linked])

  const runCompress = useCallback(async (liveMode: boolean) => {
    const current = activeRef.current
    if (!current) return
    const targetId = current.id
    const targetFile = current.file

    if (compressingRef.current) {
      pendingRef.current = true
      abortRef.current?.abort()
      return
    }
    compressingRef.current = true
    const abort = new AbortController()
    abortRef.current = abort
    setBusy(true)
    setStage('Compressing…')
    if (liveMode) setLiveActive(true)

    try {
      const form = new FormData()
      form.append('file', targetFile)
      form.append('config', JSON.stringify(configRef.current))
      form.append('stream', '1')

      const res = await fetch('/api/compress', {
        method: 'POST',
        body: form,
        headers: { Accept: 'text/event-stream' },
        signal: abort.signal,
      })
      if (!res.ok || !res.body) {
        const e = await res.json().catch(() => ({}))
        throw new Error(e.error ?? 'Compression failed')
      }

      const out = await readCompressSSE(res.body, (s) => setStage(STAGE_LABELS[s] ?? 'Compressing…'))

      const bin = Uint8Array.from(atob(out.data), (c) => c.charCodeAt(0))
      const outUrl = URL.createObjectURL(new Blob([bin], { type: 'model/gltf-binary' }))

      // Only refresh the after-viewer if this model is still the active one.
      if (activeRef.current?.id === targetId) {
        await viewerAfter.current?.loadUrl(outUrl)
      }

      setModels((ms) =>
        ms.map((m) => {
          if (m.id !== targetId) return m
          if (m.outUrl) URL.revokeObjectURL(m.outUrl)
          return {
            ...m,
            outUrl,
            outName: out.fileName,
            result: {
              sourceSize: out.sourceSize,
              outputSize: out.outputSize,
              sourceTris: out.stats.sourceTris,
              finalTris: out.stats.tris,
            },
          }
        }),
      )
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        /* superseded by a newer run */
      } else if (!liveMode) {
        toast.error(err instanceof Error ? err.message : 'Compression failed')
      } else {
        console.error('Live compress failed:', err)
      }
    } finally {
      compressingRef.current = false
      if (abortRef.current === abort) abortRef.current = null
      setBusy(false)
      setStage('Compress model')
      setLiveActive(false)
      if (pendingRef.current) {
        pendingRef.current = false
        void runRef.current(true)
      }
    }
  }, [])
  const runRef = useRef(runCompress)
  useEffect(() => {
    runRef.current = runCompress
  }, [runCompress])

  const addModel = useCallback(async (f: File) => {
    if (!f.name.toLowerCase().endsWith('.glb')) {
      toast.error('Please choose a .glb file.')
      return
    }
    const id = crypto.randomUUID()
    const srcUrl = URL.createObjectURL(f)
    const entry: ModelEntry = {
      id,
      file: f,
      srcUrl,
      srcInfo: null,
      outUrl: null,
      outName: f.name.replace(/\.glb$/i, '') + '-shrink.glb',
      result: null,
    }
    setModels((ms) => [...ms, entry])
    setActiveId(id)

    try {
      const form = new FormData()
      form.append('file', f)
      const res = await fetch('/api/inspect', { method: 'POST', body: form })
      if (!res.ok) {
        const e = await res.json().catch(() => ({}))
        throw new Error(e.error ?? 'Inspect failed')
      }
      const data = await res.json()
      setModels((ms) =>
        ms.map((m) => (m.id === id ? { ...m, srcInfo: { fileSize: data.fileSize, tris: data.tris } } : m)),
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Inspect failed')
    }
  }, [])

  const closeModel = useCallback((id: string) => {
    const list = modelsRef.current
    const idx = list.findIndex((m) => m.id === id)
    if (idx < 0) return
    const removed = list[idx]
    if (id === activeRef.current?.id && compressingRef.current) abortRef.current?.abort()
    URL.revokeObjectURL(removed.srcUrl)
    if (removed.outUrl) URL.revokeObjectURL(removed.outUrl)

    setModels((ms) => ms.filter((m) => m.id !== id))
    setActiveId((cur) => {
      if (cur !== id) return cur
      const rest = list.filter((m) => m.id !== id)
      if (rest.length === 0) return null
      return rest[Math.min(idx, rest.length - 1)].id
    })
  }, [])

  // Live recompress: debounce on config/model change while live is on.
  useEffect(() => {
    if (!live || !activeId) return
    const t = window.setTimeout(() => void runRef.current(true), 450)
    return () => window.clearTimeout(t)
  }, [config, live, activeId])

  const openFilePicker = () => fileInput.current?.click()

  const onDownload = () => {
    const a = activeRef.current
    if (!a?.outUrl) return
    const link = document.createElement('a')
    link.href = a.outUrl
    link.download = a.outName
    link.click()
  }

  const srcInfo = active?.srcInfo ?? null
  const result = active?.result ?? null
  const canDownload = !!active?.outUrl
  const heroBefore = active?.result?.sourceSize ?? active?.srcInfo?.fileSize
  const hasModels = models.length > 0

  return (
    <div
      className="relative h-screen w-full overflow-hidden bg-background text-foreground"
      onDragOver={(e) => {
        e.preventDefault()
        setDragOver(true)
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragOver(false)
        const f = e.dataTransfer.files[0]
        if (f) void addModel(f)
      }}
    >
      {/* Hidden file input */}
      <input
        ref={fileInput}
        type="file"
        accept=".glb"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void addModel(f)
          e.target.value = ''
        }}
      />

      {/* Layout: desktop left panel (lg+) + viewers */}
      <div className="flex h-full">
        {/* Desktop sidebar */}
        <aside className="hidden w-[380px] shrink-0 flex-col gap-4 overflow-y-auto border-r bg-card p-5 lg:flex">
          <div className="flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-xl border bg-gradient-to-br from-emerald-500/15 to-transparent text-lg text-emerald-400">
              ◆
            </div>
            <div className="flex-1">
              <h1 className="text-lg font-extrabold tracking-tight">GLB Shrink</h1>
              <p className="text-xs text-muted-foreground">Draco + WebP/KTX2 for real-time 3D</p>
            </div>
            <Button
              variant="outline"
              size="icon"
              aria-label="Toggle theme"
              onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
            >
              {resolvedTheme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>
          </div>

          <button
            type="button"
            onClick={openFilePicker}
            className="cursor-pointer rounded-2xl border-2 border-dashed border-border bg-background p-6 text-center transition hover:border-emerald-400/60"
          >
            <Upload className="mx-auto mb-2 size-7 text-muted-foreground" />
            <p className="font-semibold">{hasModels ? 'Add another GLB' : 'Drop your GLB here'}</p>
            <p className="text-xs text-muted-foreground">or click to browse · up to 200 MB</p>
          </button>

          {/* Layers — loaded GLBs with sizes */}
          {hasModels && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                <Layers className="size-3.5" />
                <span>Layers</span>
                <span className="ml-auto font-mono">{models.length}</span>
              </div>
              <ModelList
                models={models}
                activeId={activeId}
                onSelect={setActiveId}
                onClose={closeModel}
                onAdd={openFilePicker}
                showAdd={false}
              />
            </div>
          )}

          {active && srcInfo && (
            <p className="font-mono text-[11px] text-muted-foreground">
              {active.file.name} · {formatTris(srcInfo.tris)}
            </p>
          )}

          {active && (
            <>
              <CompressSettings
                config={config}
                setConfig={setConfig}
                ktx2Available={ktx2Available}
                live={live}
                setLive={setLive}
                liveActive={liveActive}
              />
              <Button className="w-full" disabled={busy} onClick={() => void runCompress(false)}>
                {stage}
              </Button>
            </>
          )}
        </aside>

        {/* Dominant 2-up viewers */}
        <section className="relative flex min-h-0 flex-1 flex-col md:flex-row">
          <Viewer
            ref={viewerBefore}
            tag="Before"
            accent="#ff6b6b"
            stat={srcInfo ? formatBytes(srcInfo.fileSize) : '—'}
            empty="Original model"
            showEmpty={!active}
          />
          <div className="h-px w-full bg-border md:h-auto md:w-px" />
          <Viewer
            ref={viewerAfter}
            tag="After"
            accent="#6ee7a8"
            stat={result ? formatBytes(result.outputSize) : '—'}
            empty="Compressed preview"
            showEmpty={!result}
          />
        </section>
      </div>

      {/* Viewer controls — rotation + linked cameras (top-center) */}
      {active && (
        <div className="absolute left-1/2 top-4 z-20 flex -translate-x-1/2 items-center gap-1 rounded-full border bg-card/80 p-1 shadow-lg backdrop-blur">
          <Button
            variant="ghost"
            size="icon"
            className="size-9 rounded-full"
            aria-label={spin ? 'Stop rotation' : 'Start rotation'}
            onClick={() => setSpin((s) => !s)}
          >
            {spin ? <Pause className="size-4" /> : <Play className="size-4" />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={`size-9 rounded-full ${linked ? 'text-emerald-400' : 'text-muted-foreground'}`}
            aria-label={linked ? 'Unlink views' : 'Link views'}
            onClick={() => setLinked((l) => !l)}
          >
            {linked ? <Link className="size-4" /> : <Unlink className="size-4" />}
          </Button>
        </div>
      )}

      {/* Brand (top-left) — mobile/tablet only */}
      <div className="pointer-events-none absolute left-4 top-4 z-20 flex items-center gap-2 lg:hidden">
        <div className="grid size-8 place-items-center rounded-lg border bg-card/80 text-emerald-400 backdrop-blur">◆</div>
        <span className="text-sm font-extrabold tracking-tight drop-shadow">GLB Shrink</span>
      </div>

      {/* Theme toggle (top-right) — mobile/tablet only */}
      <Button
        variant="outline"
        size="icon"
        aria-label="Toggle theme"
        onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
        className="absolute right-4 top-4 z-20 bg-card/80 backdrop-blur lg:hidden"
      >
        {resolvedTheme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
      </Button>

      {/* Full size summary + floating download — desktop bottom-center */}
      {(srcInfo || result) && (
        <div className="absolute left-1/2 bottom-4 z-20 hidden -translate-x-1/2 items-center gap-2 lg:flex">
          <CompressSummary before={heroBefore} result={result} />
          {canDownload && (
            <Button
              variant="secondary"
              onClick={onDownload}
              className="rounded-full px-4 shadow-xl backdrop-blur supports-[backdrop-filter]:bg-card/80"
            >
              <Download className="size-4" /> Download compressed GLB
            </Button>
          )}
        </div>
      )}

      {/* Empty state — centered upload prompt (mobile/tablet only) */}
      {!hasModels && (
        <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center p-6 lg:hidden">
          <button
            type="button"
            onClick={openFilePicker}
            className="pointer-events-auto flex w-full max-w-xs flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-border bg-card/80 px-8 py-10 text-center shadow-xl backdrop-blur transition hover:border-emerald-400/60"
          >
            <div className="grid size-16 place-items-center rounded-2xl bg-emerald-500/15 text-emerald-400">
              <Upload className="size-8" />
            </div>
            <p className="text-base font-bold">Upload a GLB</p>
            <p className="text-xs text-muted-foreground">tap to browse or drop a file · up to 200 MB</p>
          </button>
        </div>
      )}

      {/* Drag overlay */}
      {dragOver && (
        <div className="pointer-events-none absolute inset-0 z-30 m-3 grid place-items-center rounded-2xl border-2 border-dashed border-emerald-400 bg-emerald-500/10 backdrop-blur-sm">
          <p className="text-lg font-bold text-emerald-400">Drop your .glb here</p>
        </div>
      )}

      {/* Floating dock — mobile/tablet only, when a model is loaded */}
      {hasModels && (
        <div className="absolute inset-x-0 bottom-0 z-20 flex flex-col gap-3 p-4 lg:hidden">
          {(srcInfo || result) && (
            <div className="flex justify-start">
              <CompressSummary before={heroBefore} result={result} vertical />
            </div>
          )}
          <div className="flex items-end justify-between gap-3">
            {/* Layers — opens the model sheet (left) */}
            <Fab onClick={() => setLayersOpen(true)} label="Models">
              <Layers className="size-5" />
              {models.length > 1 && (
                <span className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-emerald-500 text-[10px] font-bold text-white">
                  {models.length}
                </span>
              )}
            </Fab>

            {/* Compress (center, primary) */}
            <Button
              className="h-12 flex-1 rounded-full bg-primary/80 text-sm font-bold shadow-lg backdrop-blur supports-[backdrop-filter]:bg-primary/80 hover:bg-primary/90"
              disabled={busy}
              onClick={() => void runCompress(false)}
            >
              {stage}
            </Button>

            {/* Download + settings (right, stacked) */}
            <div className="flex flex-col gap-2">
              {canDownload && (
                <Fab onClick={onDownload} label="Download compressed GLB">
                  <Download className="size-5" />
                </Fab>
              )}
              <Fab onClick={() => setSettingsOpen(true)} label="Compression settings">
                <Settings2 className="size-5" />
              </Fab>
            </div>
          </div>
        </div>
      )}

      {/* Layers sheet (side panel) — opened by the mobile layers FAB */}
      <Drawer direction="left" open={layersOpen} onOpenChange={setLayersOpen}>
        <DrawerContent>
          <DrawerHeader className="text-left">
            <DrawerTitle>Models</DrawerTitle>
            <DrawerDescription>Switch between loaded GLBs or add another.</DrawerDescription>
          </DrawerHeader>
          <ScrollArea className="flex-1 px-4">
            <div className="pb-4">
              <ModelList
                models={models}
                activeId={activeId}
                onSelect={(id) => {
                  setActiveId(id)
                  setLayersOpen(false)
                }}
                onClose={closeModel}
                onAdd={() => {
                  setLayersOpen(false)
                  openFilePicker()
                }}
              />
            </div>
          </ScrollArea>
        </DrawerContent>
      </Drawer>

      {/* Settings drawer (bottom panel) — opened by the mobile settings FAB */}
      <Drawer open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DrawerContent>
          <div className="mx-auto w-full max-w-2xl">
            <DrawerHeader className="text-left">
              <DrawerTitle>Compression settings</DrawerTitle>
              <DrawerDescription>
                Tune geometry, textures, and cleanup. Defaults match the recommended pipeline.
              </DrawerDescription>
            </DrawerHeader>
            <ScrollArea className="max-h-[55vh] px-4">
              <div className="pb-4">
                <CompressSettings
                  config={config}
                  setConfig={setConfig}
                  ktx2Available={ktx2Available}
                  live={live}
                  setLive={setLive}
                  liveActive={liveActive}
                />
              </div>
            </ScrollArea>
            <DrawerFooter className="flex-row gap-2">
              <Button className="flex-1" disabled={busy || !active} onClick={() => void runCompress(false)}>
                {stage}
              </Button>
              {canDownload && (
                <Button variant="secondary" onClick={onDownload}>
                  <Download className="size-4" /> Download
                </Button>
              )}
              <DrawerClose asChild>
                <Button variant="outline">Done</Button>
              </DrawerClose>
            </DrawerFooter>
          </div>
        </DrawerContent>
      </Drawer>
    </div>
  )
}
