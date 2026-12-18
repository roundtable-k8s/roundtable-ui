import { useMemo, useState } from 'react'
import { TrendingUp } from 'lucide-react'
import type { Knight } from '../../hooks/useFleet'
import { useHistoryIndex, useHistorySeries } from '../../hooks/useHistory'
import { historyWindow, queryListed, quantileSeries, rangeOptions } from '../../lib/history'
import { formatSecondsLadder } from '../../lib/format'
import { RangePicker } from '../RangePicker'
import { TrendChart } from '../TrendChart'

const fmt = (v: number) => formatSecondsLadder(v)

/** Task duration and queue wait (p50, p95) for one knight. Renders nothing when history is not configured. */
export function KnightTrendsSection({ knight, now = Date.now() }: { knight: Knight; now?: number }) {
  const { index } = useHistoryIndex()
  // Stryker disable next-line StringLiteral: an empty key matches no option, so the fallback to options[0] (also 24 hours) shows the same range
  const [rangeKey, setRangeKey] = useState('24h')
  const options = useMemo(() => rangeOptions(index?.limits), [index?.limits])
  const range = options.find((o) => o.key === rangeKey) ?? options[0]
  // Re-computed per minute-aligned `now`, so the URL is stable between renders.
  const win = useMemo(() => (index ? historyWindow(range, now, index.limits) : null), [index, range, now])
  const showDuration = queryListed(index, 'duration')
  const showWait = queryListed(index, 'queue-wait')
  const opts = { table: knight.table, knight: knight.name }
  const duration = useHistorySeries(showDuration ? 'duration' : null, win, opts)
  const wait = useHistorySeries(showWait ? 'queue-wait' : null, win, opts)

  // Stryker disable next-line LogicalOperator,ConditionalExpression: win is set exactly when index is, and with no index no query is listed, so this check and the one below give the same result
  if (!index || !win) return null
  if (!showDuration && !showWait) return null

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-medium text-gray-400 flex items-center gap-2">
          <TrendingUp className="w-4 h-4" />
          Trends
        </h3>
        <RangePicker options={options} value={range.key} onChange={setRangeKey} />
      </div>
      <div className="space-y-4">
        {showDuration && (
          <TrendChart title="Task duration" series={quantileSeries(duration.data)} start={win.from} end={win.to} step={win.step} format={fmt}
            empty={duration.loading ? 'Loading…' : duration.error ? 'Could not load this chart' : 'No data in this range'} />
        )}
        {showWait && (
          <TrendChart title="Queue wait" series={quantileSeries(wait.data)} start={win.from} end={win.to} step={win.step} format={fmt}
            empty={wait.loading ? 'Loading…' : wait.error ? 'Could not load this chart' : 'No data in this range'} />
        )}
      </div>
    </div>
  )
}
