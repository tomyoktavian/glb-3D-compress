import { Plus, X } from 'lucide-react'

import { formatBytes } from '@/lib/compress'
import type { ModelEntry } from '@/lib/model'

interface ModelListProps {
  models: ModelEntry[]
  activeId: string | null
  onSelect: (id: string) => void
  onClose: (id: string) => void
  onAdd: () => void
  /** Show the dashed "Add GLB" button at the end of the list. */
  showAdd?: boolean
  className?: string
}

export function ModelList({
  models,
  activeId,
  onSelect,
  onClose,
  onAdd,
  showAdd = true,
  className = '',
}: ModelListProps) {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {models.map((m) => {
        const active = m.id === activeId
        const size = m.srcInfo ? formatBytes(m.srcInfo.fileSize) : 'Inspecting…'
        return (
          <div
            key={m.id}
            onClick={() => onSelect(m.id)}
            className={`group flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 transition ${
              active
                ? 'border-emerald-400/60 bg-emerald-500/10'
                : 'border-border bg-card/60 hover:bg-muted/50'
            }`}
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold">{m.file.name}</p>
              <p className="font-mono text-[11px] text-muted-foreground">
                {size}
                {m.result && (
                  <>
                    {' → '}
                    <span className="text-emerald-500">{formatBytes(m.result.outputSize)}</span>
                  </>
                )}
              </p>
            </div>
            <button
              type="button"
              aria-label={`Remove ${m.file.name}`}
              onClick={(e) => {
                e.stopPropagation()
                onClose(m.id)
              }}
              className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground/70 transition hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>
        )
      })}

      {showAdd && (
        <button
          type="button"
          onClick={onAdd}
          className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-[13px] font-semibold text-muted-foreground transition hover:border-emerald-400/60 hover:text-foreground"
        >
          <Plus className="size-4" /> Add GLB
        </button>
      )}
    </div>
  )
}
