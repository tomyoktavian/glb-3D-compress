import type { Dispatch, ReactNode, SetStateAction } from 'react'
import { RotateCcw } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  baseFromQuality,
  hintForQuality,
  makeConfig,
  PRESETS,
  type CompressConfig,
  type KTX2Mode,
  type MeshMethod,
  type TextureFormat,
} from '@/lib/compress'

// ── Small control rows ──
function RangeRow(props: {
  label: string
  value: number
  min: number
  max: number
  step: number
  display: (v: number) => string
  onChange: (v: number) => void
}) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs font-semibold text-muted-foreground">
        <span>{props.label}</span>
        <span className="font-mono text-foreground">{props.display(props.value)}</span>
      </div>
      <Slider
        value={[props.value]}
        min={props.min}
        max={props.max}
        step={props.step}
        onValueChange={(v) => props.onChange(Array.isArray(v) ? v[0] : v)}
      />
    </div>
  )
}

function SwitchRow(props: {
  label: string
  hint?: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <label className="flex cursor-pointer items-center gap-3 text-[13px] font-semibold">
      <Switch checked={props.checked} onCheckedChange={props.onChange} />
      <span>
        {props.label}
        {props.hint && <span className="block text-[11px] font-medium text-muted-foreground">{props.hint}</span>}
      </span>
    </label>
  )
}

function Group(props: { title?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2.5">
      {props.title && (
        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{props.title}</p>
      )}
      {props.children}
    </div>
  )
}

interface CompressSettingsProps {
  config: CompressConfig
  setConfig: Dispatch<SetStateAction<CompressConfig>>
  ktx2Available: boolean
  live: boolean
  setLive: (v: boolean) => void
  liveActive: boolean
}

export function CompressSettings({
  config: cfg,
  setConfig,
  ktx2Available,
  live,
  setLive,
  liveActive,
}: CompressSettingsProps) {
  const setQuality = (q: number) =>
    setConfig((c) => {
      const b = baseFromQuality(q)
      return {
        ...c,
        quality: q,
        simplify: { ...c.simplify, ratio: b.ratio, error: b.error },
        texture: { ...c.texture, maxSize: b.edge },
      }
    })
  const patchMeshDraco = (k: keyof CompressConfig['mesh']['draco'], v: number) =>
    setConfig((c) => ({ ...c, mesh: { ...c.mesh, draco: { ...c.mesh.draco, [k]: v } } }))
  const patchSimplify = (p: Partial<CompressConfig['simplify']>) =>
    setConfig((c) => ({ ...c, simplify: { ...c.simplify, ...p } }))
  const patchTexture = (p: Partial<CompressConfig['texture']>) =>
    setConfig((c) => ({ ...c, texture: { ...c.texture, ...p } }))
  const patchKtx2 = (p: Partial<CompressConfig['texture']['ktx2']>) =>
    setConfig((c) => ({ ...c, texture: { ...c.texture, ktx2: { ...c.texture.ktx2, ...p } } }))
  const patchCleanup = (k: keyof CompressConfig['cleanup'], v: boolean) =>
    setConfig((c) => ({ ...c, cleanup: { ...c.cleanup, [k]: v } }))

  const isKtx2 = cfg.texture.format === 'ktx2'

  return (
    <div className="flex flex-col gap-5">
      {/* Quality */}
      <Group>
        <p className="text-[13px] font-bold">How sharp should it look?</p>
        <div className="grid grid-cols-3 gap-2">
          {PRESETS.map((p) => {
            const active = Math.abs(cfg.quality - p.quality) < 1
            return (
              <Button
                key={p.quality}
                type="button"
                variant={active ? 'default' : 'outline'}
                onClick={() => setQuality(p.quality)}
                className="h-auto flex-col gap-0.5 py-2.5"
              >
                <span className="text-lg leading-none">{p.icon}</span>
                <span className="text-[11px] font-bold">{p.label}</span>
                <span className="text-[9px] font-normal opacity-70">{p.hint}</span>
              </Button>
            )
          })}
        </div>
        <RangeRow
          label="Smaller file → Sharper look"
          value={cfg.quality}
          min={0}
          max={100}
          step={1}
          display={(v) => String(v)}
          onChange={setQuality}
        />
        <p className="text-[11px] leading-relaxed text-muted-foreground">{hintForQuality(cfg.quality)}</p>
        <label className="flex cursor-pointer items-center gap-3 rounded-lg border bg-muted/40 px-3 py-2.5 text-[13px] font-semibold">
          <Switch checked={live} onCheckedChange={setLive} />
          <span className="flex-1">
            Live preview
            <span className="block text-[11px] font-medium text-muted-foreground">
              recompress automatically as you tune
            </span>
          </span>
          {liveActive && <span className="size-2 animate-pulse rounded-full bg-emerald-400" />}
        </label>
      </Group>

      <Separator />

      <Group title="Geometry compression">
        <div className="flex flex-col gap-1.5">
          <Label className="text-xs text-muted-foreground">Method</Label>
          <Select
            value={cfg.mesh.method}
            onValueChange={(v) => setConfig((c) => ({ ...c, mesh: { ...c.mesh, method: v as MeshMethod } }))}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="draco">Draco — smallest, web-ready</SelectItem>
              <SelectItem value="meshopt">Meshopt — fast GPU decode</SelectItem>
              <SelectItem value="quantize">Quantize only</SelectItem>
              <SelectItem value="none">None (keep float precision)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className={`grid grid-cols-2 gap-x-4 gap-y-2.5 ${cfg.mesh.method === 'none' ? 'pointer-events-none opacity-40' : ''}`}>
          {(['position', 'normal', 'texcoord', 'color', 'generic'] as const).map((k) => (
            <RangeRow
              key={k}
              label={k[0].toUpperCase() + k.slice(1)}
              value={cfg.mesh.draco[k]}
              min={8}
              max={16}
              step={1}
              display={(v) => String(v)}
              onChange={(v) => patchMeshDraco(k, v)}
            />
          ))}
        </div>
      </Group>

      <Separator />

      <Group>
        <SwitchRow label="Simplify mesh" checked={cfg.simplify.enabled} onChange={(v) => patchSimplify({ enabled: v })} />
        <div className={`flex flex-col gap-2.5 pl-6 ${cfg.simplify.enabled ? '' : 'pointer-events-none opacity-40'}`}>
          <RangeRow label="Strength" value={cfg.simplify.ratio} min={0} max={1} step={0.001} display={(v) => v.toFixed(3)} onChange={(v) => patchSimplify({ ratio: v })} />
          <RangeRow label="Error tolerance" value={cfg.simplify.error} min={0} max={0.1} step={0.001} display={(v) => v.toFixed(3)} onChange={(v) => patchSimplify({ error: v })} />
          <SwitchRow label="Lock borders" hint="preserve open edges" checked={cfg.simplify.lockBorder} onChange={(v) => patchSimplify({ lockBorder: v })} />
        </div>
      </Group>

      <Separator />

      <Group>
        <SwitchRow label="Compress textures" checked={cfg.texture.enabled} onChange={(v) => patchTexture({ enabled: v })} />
        <div className={`flex flex-col gap-2.5 pl-6 ${cfg.texture.enabled ? '' : 'pointer-events-none opacity-40'}`}>
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs text-muted-foreground">Format</Label>
            <Select value={cfg.texture.format} onValueChange={(v) => patchTexture({ format: v as TextureFormat })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="webp">WebP — best all-round</SelectItem>
                <SelectItem value="avif">AVIF — smallest, slower</SelectItem>
                <SelectItem value="jpeg">JPEG — no alpha</SelectItem>
                <SelectItem value="png">PNG — lossless</SelectItem>
                {ktx2Available && <SelectItem value="ktx2">KTX2 — GPU-compressed (Basis)</SelectItem>}
              </SelectContent>
            </Select>
          </div>
          {!isKtx2 && (
            <RangeRow label="Quality" value={cfg.texture.quality} min={1} max={100} step={1} display={(v) => String(v)} onChange={(v) => patchTexture({ quality: v })} />
          )}
          {isKtx2 && (
            <div className="flex flex-col gap-2.5 rounded-md border border-dashed p-2.5">
              <div className="flex flex-col gap-1.5">
                <Label className="text-xs text-muted-foreground">KTX2 mode</Label>
                <Select value={cfg.texture.ktx2.mode} onValueChange={(v) => patchKtx2({ mode: v as KTX2Mode })}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="etc1s">ETC1S — smallest VRAM</SelectItem>
                    <SelectItem value="uastc">UASTC — higher quality</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <RangeRow label="KTX2 quality" value={cfg.texture.ktx2.quality} min={1} max={255} step={1} display={(v) => String(v)} onChange={(v) => patchKtx2({ quality: v })} />
            </div>
          )}
          <RangeRow label="Max size" value={cfg.texture.maxSize} min={64} max={2048} step={64} display={(v) => `${v}px`} onChange={(v) => patchTexture({ maxSize: v })} />
        </div>
      </Group>

      <Separator />

      <Group title="Cleanup">
        <div className="grid grid-cols-2 gap-2.5">
          <SwitchRow label="Weld" checked={cfg.cleanup.weld} onChange={(v) => patchCleanup('weld', v)} />
          <SwitchRow label="Dedupe" checked={cfg.cleanup.dedup} onChange={(v) => patchCleanup('dedup', v)} />
          <SwitchRow label="Prune" checked={cfg.cleanup.prune} onChange={(v) => patchCleanup('prune', v)} />
          <SwitchRow label="Smooth normals" checked={cfg.cleanup.recomputeNormals} onChange={(v) => patchCleanup('recomputeNormals', v)} />
          <SwitchRow label="Flatten" checked={cfg.cleanup.flatten} onChange={(v) => patchCleanup('flatten', v)} />
          <SwitchRow label="Join meshes" checked={cfg.cleanup.join} onChange={(v) => patchCleanup('join', v)} />
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="self-start text-muted-foreground"
          onClick={() => setConfig((c) => makeConfig(c.quality))}
        >
          <RotateCcw className="size-3.5" /> Reset to preset defaults
        </Button>
      </Group>
    </div>
  )
}
