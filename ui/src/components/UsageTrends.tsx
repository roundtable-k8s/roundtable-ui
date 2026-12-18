import { useMemo, useState } from 'react'
import { TrendingUp } from 'lucide-react'
import { useTableFilter } from '../hooks/useTableFilter'
import { useUsage } from '../hooks/useUsage'
import { formatCost, formatDay } from '../lib/format'
import {
  USAGE_RANGES, cost, group, sumSeries, tokenSeries, totalSeries, usageSeries, usageWindow,
  type UsageGroup, type UsageResponse, type UsageWindow,
} from '../lib/usage'
import type { TrendSeries } from '../lib/history'
import { RangePicker } from './RangePicker'
import { TrendChart } from './TrendChart'

const DAY = 86400
const tokens = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}k` : String(Math.round(v)))

function Chart({ title, series, w, format, loading, error }: {
  title: string; series: TrendSeries[]; w: UsageWindow; format: (v: number) => string; loading: boolean; error: string | null
}) {
  return (
    <TrendChart title={title} series={series} start={w.days[0]} end={w.end} step={DAY} format={format}
      empty={loading ? 'Loading…' : error ? 'Could not load this chart' : 'No usage records in this range'} />
  )
}

/** Cost for the days shown, and how far back the records reach. */
function Summary({ total, resp, days }: { total: number; resp: UsageResponse | null; days: number }) {
  const oldest = resp?.oldestRecordAt
  return (
    <p className="text-xs text-gray-400" data-testid="usage-summary">
      <span className="text-roundtable-gold text-base font-semibold">{formatCost(total)}</span> over {days} days
      {oldest ? <> · records reach back to {formatDay(oldest)}</> : <> · no records yet</>}
      {' '}· work the table ran (tasks and chain steps), not desktop or other client sessions
    </p>
  )
}

/**
 * Cost and tokens per day from the table's usage records (GET /api/usage), by knight, model and kind of work.
 * Days before the oldest record are a gap ("no data"); days after it with no records are zero.
 * Renders nothing when the API answers "usage not available".
 */
export function UsageTrends({ now = Date.now() }: { now?: number }) {
  const { table } = useTableFilter()
  // Stryker disable next-line StringLiteral: an empty key finds no range and falls back to the first, which is also 7d
  const [rangeKey, setRangeKey] = useState('7d')
  const [knight, setKnight] = useState('')
  const range = USAGE_RANGES.find((r) => r.key === rangeKey) ?? USAGE_RANGES[0]
  const nDays = Math.round(range.seconds / DAY)
  const w = useMemo(() => usageWindow(nDays, now), [nDays, now])
  const opts = (g: UsageGroup) => ({ table: table || undefined, groupBy: [g] })
  const byKnight = useUsage(w, opts('knight'))
  const byModel = useUsage(w, opts('model'), !byKnight.unavailable)
  const byKind = useUsage(w, opts('kind'), !byKnight.unavailable)

  const costByKnight = useMemo(() => [...totalSeries(byKnight.data, w, cost), ...usageSeries(byKnight.data, w, cost, group('knight'))], [byKnight.data, w])
  const knights = useMemo(() => costByKnight.filter((s) => s.key !== 'Total').map((s) => s.key), [costByKnight])
  const tokenSeriesFor = useMemo(() => tokenSeries(byKnight.data, w, knight || undefined), [byKnight.data, w, knight])
  const costByModel = useMemo(() => usageSeries(byModel.data, w, cost, group('model')), [byModel.data, w])
  const costByKind = useMemo(() => usageSeries(byKind.data, w, cost, group('kind')), [byKind.data, w])

  if (byKnight.unavailable) return null

  const total = sumSeries(totalSeries(byKnight.data, w, cost))
  return (
    <section aria-label="Usage trends" className="mt-6 bg-roundtable-slate border border-roundtable-steel rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-white flex items-center gap-2">
          <TrendingUp className="w-5 h-5 text-roundtable-gold" aria-hidden />
          Cost and tokens per day
        </h2>
        <RangePicker options={USAGE_RANGES} value={range.key} onChange={setRangeKey} />
      </div>
      <Summary total={total} resp={byKnight.data} days={nDays} />
      <Chart title="Cost per day, by knight" series={costByKnight} w={w} format={formatCost} loading={byKnight.loading} error={byKnight.error} />
      <div className="flex items-center gap-2 text-xs text-gray-400">
        <label htmlFor="usage-knight">Tokens for</label>
        <select id="usage-knight" value={knight} onChange={(e) => setKnight(e.target.value)}
          className="bg-roundtable-navy border border-roundtable-steel rounded px-2 py-1 text-gray-200">
          <option value="">All knights</option>
          {knights.map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
      </div>
      <Chart title="Tokens per day, by type" series={tokenSeriesFor} w={w} format={tokens} loading={byKnight.loading} error={byKnight.error} />
      <Chart title="Cost per day, by model" series={costByModel} w={w} format={formatCost} loading={byModel.loading} error={byModel.error} />
      <Chart title="Cost per day, by kind of work (task or chain step)" series={costByKind} w={w} format={formatCost} loading={byKind.loading} error={byKind.error} />
    </section>
  )
}
