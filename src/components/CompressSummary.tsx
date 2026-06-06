import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { formatBytes, formatTris, savingsPercent } from '@/lib/compress'
import type { ResultInfo } from '@/lib/model'

interface CompressSummaryProps {
  before?: number
  result: ResultInfo | null
  /** Extra utility classes for positioning (mobile vs desktop). */
  className?: string
  /** Stack the info into a flex-col box (mobile floating use). */
  vertical?: boolean
}

export function CompressSummary({ before, result, className = '', vertical }: CompressSummaryProps) {
  const sizes = (
    <div className="flex items-center gap-2">
      <span className="font-mono text-sm font-bold text-red-400 line-through decoration-2">
        {before != null ? formatBytes(before) : '—'}
      </span>
      <span className="text-muted-foreground">→</span>
      <span className="font-mono text-sm font-bold text-emerald-400">
        {result ? formatBytes(result.outputSize) : '—'}
      </span>
    </div>
  )

  if (vertical) {
    return (
      <Card
        className={`flex w-fit absolute bottom-[50%] flex-col gap-1 rounded-2xl px-3 py-2 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-card/80 ${className}`}
      >
      <Badge variant={result ? 'default' : 'secondary'} className="font-mono text-[10px]">
        {result ? savingsPercent(result.sourceSize, result.outputSize) : 'Ready'}
      </Badge>
        {sizes}
        {result && (
          <span className="font-mono text-[11px] text-muted-foreground">
            {formatTris(result.sourceTris)} → {formatTris(result.finalTris)}
          </span>
        )}
      </Card>
    )
  }

  return (
    <Card
      className={`flex flex-row items-center gap-2.5 rounded-full px-4 py-2 shadow-xl backdrop-blur supports-[backdrop-filter]:bg-card/80 ${className}`}
    >
      {sizes}
      {result && (
        <span className="hidden border-l pl-2.5 font-mono text-[11px] text-muted-foreground sm:inline">
          {formatTris(result.sourceTris)} → {formatTris(result.finalTris)}
        </span>
      )}
    </Card>
  )
}
