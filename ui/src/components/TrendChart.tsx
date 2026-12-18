import { useState } from 'react'
import type { TrendSeries } from '../lib/history'
import { segments } from '../lib/history'

const W = 400
const H = 100
const COLORS = ['stroke-roundtable-gold', 'stroke-sky-400', 'stroke-emerald-400', 'stroke-red-400', 'stroke-violet-400']
const SWATCH = ['bg-roundtable-gold', 'bg-sky-400', 'bg-emerald-400', 'bg-red-400', 'bg-violet-400']

/**
 * A line chart over time. It takes plain series, so any page can feed it from any endpoint
 * (it never fetches). Where a series has no point for a step, the line breaks: a gap is
 * drawn, never a zero. A lone point is drawn as a dot. Hovering shows the nearest point.
 *
 * start / end are unix seconds, step the spacing of points in seconds.
 */
export function TrendChart({ title, series, start, end, step, format, empty = 'No data in this range' }: {
  title: string
  series: TrendSeries[]
  start: number
  end: number
  step: number
  format: (v: number) => string
  empty?: string
}) {
  const [hover, setHover] = useState<number | null>(null) // unix seconds

  const all = series.flatMap((s) => s.points).filter((p) => Number.isFinite(p.v))
  const span = Math.max(1, end - start)
  const max = Math.max(...all.map((p) => p.v), 0)
  const x = (t: number) => ((t - start) / span) * W
  const y = (v: number) => H - 2 - (max > 0 ? (v / max) * (H - 4) : 0)

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const px = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0
    const t = start + px * span
    let best: number | null = null
    for (const p of all) if (best == null || Math.abs(p.t - t) < Math.abs(best - t)) best = p.t
    setHover(best)
  }

  // Stryker disable next-line ConditionalExpression,ArrayDeclaration: hoverRows is only read when hover is set
  const hoverRows = hover == null ? [] : series.flatMap((s) => {
    const p = s.points.find((q) => q.t === hover)
    return p ? [{ label: s.label, v: p.v }] : []
  })

  return (
    <figure className="m-0" data-testid={`trend-${title}`}>
      <figcaption className="flex items-center justify-between text-xs text-gray-400 mb-1">
        <span>{title}</span>
        <span className="flex gap-3">
          {series.map((s, i) => (
            <span key={s.key} className="inline-flex items-center gap-1">
              <span className={`inline-block w-2 h-2 rounded-full ${SWATCH[i % SWATCH.length]}`} aria-hidden />
              {s.label}
            </span>
          ))}
        </span>
      </figcaption>
      {all.length === 0 ? (
        <p className="text-xs text-gray-400 py-4 text-center border border-dashed border-roundtable-steel/50 rounded">{empty}</p>
      ) : (
        <div className="relative">
          <div className="absolute left-0 top-0 text-[10px] text-gray-400 leading-none">{format(max)}</div>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-24 overflow-visible"
            preserveAspectRatio="none"
            role="img"
            aria-label={`${title}: ${series.map((s) => `${s.label} latest ${format(s.points[s.points.length - 1]?.v ?? NaN)}`).join(', ')}`}
            onMouseMove={onMove}
            onMouseLeave={() => setHover(null)}
          >
            <line x1={0} x2={W} y1={H - 1} y2={H - 1} className="stroke-roundtable-steel" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            {series.map((s, i) =>
              segments(s.points, step).map((seg, j) =>
                seg.length === 1 ? (
                  <circle key={`${s.key}-${j}`} data-testid="trend-dot" cx={x(seg[0].t)} cy={y(seg[0].v)} r={2} className={`${COLORS[i % COLORS.length].replace('stroke-', 'fill-')}`} />
                ) : (
                  <path
                    key={`${s.key}-${j}`}
                    data-testid="trend-segment"
                    d={seg.map((p, k) => `${k === 0 ? 'M' : 'L'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join(' ')}
                    fill="none"
                    className={COLORS[i % COLORS.length]}
                    strokeWidth={2}
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                ),
              ),
            )}
            {hover != null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} className="stroke-gray-300" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
          </svg>
          {hover != null && (
            <div role="status" className="absolute right-0 top-0 z-10 whitespace-nowrap rounded-md border border-roundtable-steel bg-roundtable-navy px-2 py-1 text-[11px] text-gray-200 shadow-lg pointer-events-none">
              <div className="text-gray-400">{new Date(hover * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
              {hoverRows.map((r) => <div key={r.label}>{r.label}: {format(r.v)}</div>)}
            </div>
          )}
        </div>
      )}
    </figure>
  )
}
