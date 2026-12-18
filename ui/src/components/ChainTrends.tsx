import { useMemo, useState } from 'react'
import { TrendingUp } from 'lucide-react'
import { useHistoryIndex, useHistorySeries } from '../hooks/useHistory'
import { usePolledFetch } from '../hooks/usePolledFetch'
import {
  chainCostSeries, chainSuccessRates, chainUsageUrl, historyWindow, labelSeries, queryListed, rangeOptions, segments, USAGE_MAX_RANGE, stepQuantileSeries,
  type HistoryWindow, type TrendSeries,
} from '../lib/history'
import type { UsageResponse } from '../lib/usage'
import { RangePicker } from './RangePicker'
import { TrendChart } from './TrendChart'

const count = (v: number) => String(Math.round(v * 10) / 10)
const secs = (v: number) => (v >= 60 ? `${Math.round(v / 6) / 10}m` : `${Math.round(v * 10) / 10}s`)
const usd = (v: number) => `$${v >= 1 ? v.toFixed(2) : v.toFixed(3)}`

function PromChart({ title, query, win, chain, table, pick }: {
  title: string; query: string; win: HistoryWindow; chain: string; table?: string
  pick: (resp: Parameters<typeof labelSeries>[0]) => TrendSeries[]
}) {
  const { data, loading, error } = useHistorySeries(query, win, { chain, table })
  return <TrendChart title={title} series={pick(data)} start={win.from} end={win.to} step={win.step}
    format={query === 'chain-step-duration' ? secs : count}
    empty={loading ? 'Loading…' : error ? 'Could not load this chart' : 'No data in this range'} />
}

/**
 * Trends of one template chain: runs per day by outcome, no-op runs and step duration from the history
 * endpoints, cost per day and per run from the usage summary. The two sources are independent: a chart
 * group is hidden when its source is missing, and with both missing this renders nothing.
 */
export function ChainTrends({ chain, table, now = Date.now() }: { chain: string; table?: string; now?: number }) {
  const { index } = useHistoryIndex()
  // Stryker disable next-line StringLiteral: an unknown key falls back to options[0], which is the 7-day option, so '' behaves the same
  const [rangeKey, setRangeKey] = useState('7d')
  const options = useMemo(() => rangeOptions(index?.limits).filter((o) => o.key !== '24h'), [index?.limits])
  const range = options.find((o) => o.key === rangeKey) ?? options[0]
  // Without the history index the limits are the server's defaults, so usage still gets a window.
  const win = useMemo(() => historyWindow(range, now, index?.limits, true), [index?.limits, range, now])
  // Stryker disable next-line ArrayDeclaration,BlockStatement: the deps list is constant either way, and an empty catch block returns undefined like the explicit return
  const tz = useMemo(() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return undefined } }, [])
  const usageUrl = chainUsageUrl(win, chain, table, tz)
  const usage = usePolledFetch<UsageResponse | null>(usageUrl, 0, null)
  const usageOk = usage.data != null && !usage.error
  const cost = useMemo(() => chainCostSeries(usage.data, chain), [usage.data, chain])

  // Stryker disable next-line StringLiteral: the no-op query returns only this chain's series and the label is overwritten with 'no-op', so the label key is unobservable
  const pickNoop = (d: Parameters<typeof labelSeries>[0]) => labelSeries(d, 'chain').map((s) => ({ ...s, label: 'no-op' }))
  const showRuns = queryListed(index, 'chain-runs')
  const showNoop = queryListed(index, 'chain-noop-runs')
  const showSteps = queryListed(index, 'chain-step-duration')
  const showProm = showRuns || showNoop || showSteps
  if (!showProm && !usageOk) return null

  return (
    <section aria-label="Chain trends" className="mt-3">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-white flex items-center gap-2">
          <TrendingUp className="w-4 h-4" aria-hidden />
          Trends
        </h3>
        <RangePicker options={options} value={range.key} onChange={setRangeKey} />
      </div>
      <div className="space-y-4 bg-roundtable-navy/40 border border-roundtable-steel/50 rounded-lg p-3">
        {showRuns && <PromChart title="Runs per day, by outcome" query="chain-runs" win={win} chain={chain} table={table} pick={(d) => labelSeries(d, 'status')} />}
        {showNoop && <PromChart title="No-op runs per day" query="chain-noop-runs" win={win} chain={chain} table={table} pick={pickNoop} />}
        {showSteps && <PromChart title="Step duration p50" query="chain-step-duration" win={win} chain={chain} table={table} pick={(d) => stepQuantileSeries(d, '0.5')} />}
        {showSteps && <PromChart title="Step duration p95" query="chain-step-duration" win={win} chain={chain} table={table} pick={(d) => stepQuantileSeries(d, '0.95')} />}
        {usageOk && (
          <>
            {win.to - win.from > USAGE_MAX_RANGE && (
              <p className="col-span-full text-xs text-muted-foreground">Cost charts show only the last 30 days (the usage endpoint's limit).</p>
            )}
            <TrendChart title="Cost per day" series={cost.cost} start={win.from} end={win.to} step={win.step} format={usd} />
            <TrendChart title="Cost per run" series={cost.perRun} start={win.from} end={win.to} step={win.step} format={usd} />
          </>
        )}
      </div>
    </section>
  )
}

/** Success rate per day as a tiny line, for the Chains list. Draws nothing without points. */
export function SuccessSparkline({ chain, points, step }: { chain: string; points: { t: number; v: number }[]; step: number }) {
  if (points.length === 0) return null
  const W = 80
  const H = 18
  const t0 = points[0].t
  const span = Math.max(1, points[points.length - 1].t - t0)
  const x = (t: number) => (points.length === 1 ? W / 2 : ((t - t0) / span) * W)
  const y = (v: number) => H - 1 - v * (H - 2)
  const last = points[points.length - 1].v
  return (
    <svg data-testid="success-sparkline" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img"
      aria-label={`${chain} success rate, latest ${Math.round(last * 100)}%`}>
      <title>{`Success rate, latest ${Math.round(last * 100)}%`}</title>
      {segments(points, step).map((seg, i) => seg.length === 1
        ? <circle key={i} cx={x(seg[0].t)} cy={y(seg[0].v)} r={1.5} className="fill-emerald-400" />
        : <path key={i} d={seg.map((p, k) => `${k === 0 ? 'M' : 'L'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join(' ')}
            fill="none" className="stroke-emerald-400" strokeWidth={1.5} strokeLinejoin="round" />)}
    </svg>
  )
}

/** Success rates for every template chain over the last 7 days, by day; an empty map when the metrics are missing. */
export function useChainSuccess(now: number, table?: string): { rates: Map<string, { t: number; v: number }[]>; step: number } {
  const { index } = useHistoryIndex()
  const ok = queryListed(index, 'chain-runs')
  const win = useMemo(() => (ok && index ? historyWindow(rangeOptions(index.limits)[1], now, index.limits, true) : null), [ok, index, now])
  const { data } = useHistorySeries('chain-runs', win, { table })
  const noopWin = useMemo(() => (win && queryListed(index, 'chain-noop-runs') ? win : null), [win, index])
  const { data: noop } = useHistorySeries('chain-noop-runs', noopWin, { table })
  const rates = useMemo(() => chainSuccessRates(data, noop), [data, noop])
  return { rates, step: win?.step ?? 86400 }
}
