import { useEffect, useState } from 'react'
import type { Chain } from '../lib/types'
import { timelineRows } from '../lib/chainTimeline'
import { phaseColor } from '../lib/status'
import { formatSecondsLadder } from '../lib/format'
import { CostTag } from './CostTag'

const clampPct = (n: number) => Math.min(100, Math.max(0, n))

/** Chain run timeline: one bar per step on the run's shared time axis. */
export function ChainTimeline({ chain, now: nowProp, selected, onSelect }: {
  chain: Chain
  now?: number
  selected?: string | null
  onSelect?: (name: string) => void
}) {
  const running = nowProp === undefined && !chain.completionTime && chain.phase === 'Running'
  const [tick, setTick] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    setTick(Date.now())
    const id = setInterval(() => setTick(Date.now()), 1000)
    return () => clearInterval(id)
  }, [running])
  const now = nowProp ?? (running ? tick : Date.now())
  const rows = timelineRows(chain, now)
  // Stryker disable next-line ArrayDeclaration: the fallback list only adds an entry under an undefined key, and row names are always strings, so it is never read
  const byName = new Map((chain.steps ?? []).map(s => [s.name, s]))
  if (rows.length === 0) return <p className="text-xs text-gray-400">No steps.</p>
  return (
    <div className="space-y-1" role="list" aria-label="Chain run timeline">
      {rows.map(row => {
        // Stryker disable next-line ConditionalExpression: a row without a bar has no duration and renders '—' either way (formatSecondsLadder(NaN) is '—'), and a barred row always has one
        const dur = row.durationMs === undefined ? null : formatSecondsLadder(row.durationMs / 1000)
        // Stryker disable next-line StringLiteral: ', no bar' is only reached by rows without a bar, and those render no label
        const label = `${row.name}: ${row.phase}${dur ? `, ${dur}` : ', no bar'}`
        // Stryker disable next-line StringLiteral: bar class names are styling only; the bar's position, width and label are asserted
        const barClass = `absolute top-0 h-5 rounded border overflow-hidden whitespace-nowrap px-1 leading-5 ${phaseColor(row.phase)}`
        // Stryker disable next-line StringLiteral: the gold highlight and the empty class on other rows are styling; the selection state is asserted through data-selected
        const rowClass = `flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs rounded px-1 ${selected === row.name ? 'bg-roundtable-gold/10' : ''}`
        return (
          <div key={row.name} role="listitem" data-selected={selected === row.name}
            className={rowClass}>
            {/* eslint-disable-next-line no-restricted-syntax -- clickable timeline row, not a design-system button */}
            <button type="button" onClick={() => onSelect?.(row.name)}
              className="w-32 shrink-0 truncate text-left text-gray-300 hover:text-white" title={row.name}>
              {row.name}
            </button>
            <div className="relative h-5 min-w-[7rem] flex-1 bg-roundtable-navy rounded">
              {row.startPct !== undefined && (
                <div data-testid={`bar-${row.name}`} role="img" aria-label={label}
                  className={barClass}
                  style={{ left: `${row.startPct}%`, width: `${row.widthPct}%`, minWidth: '2px' }}>
                  {row.rounds?.map(r => {
                    const left = clampPct(row.widthPct ? ((r.startPct - (row.startPct ?? 0)) / row.widthPct) * 100 : 0)
                    const width = clampPct(row.widthPct ? (r.widthPct / row.widthPct) * 100 : 100)
                    return (
                    <span key={r.iteration} data-testid={`round-${row.name}-${r.iteration}`} role="img"
                      aria-label={`Round ${r.iteration}: ${formatSecondsLadder(r.durationMs / 1000)}`}
                      title={`Round ${r.iteration}: ${formatSecondsLadder(r.durationMs / 1000)}`}
                      className="absolute top-0 h-5 border-l border-r border-black/40 bg-white/20"
                      style={{
                        left: `${left}%`,
                        width: `${Math.min(width, 100 - left)}%`,
                      }} />
                    )
                  })}
                </div>
              )}
            </div>
            <span className="min-w-24 shrink-0 whitespace-nowrap text-gray-400">{row.phase}{row.rounds ? ` · ${row.rounds.length}r` : ''}</span>
            <span className="min-w-14 shrink-0 whitespace-nowrap text-right text-gray-400">{dur ?? '—'}</span>
            {/* Stryker disable next-line OptionalChaining: every row name comes from chain.steps, so the lookup always finds its step */}
            <CostTag costUSD={row.costUSD} notional={byName.get(row.name)?.costNotional} className="min-w-24 shrink-0 justify-end whitespace-nowrap text-gray-300" />
          </div>
        )
      })}
    </div>
  )
}
