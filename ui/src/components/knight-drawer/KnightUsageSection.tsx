import { useMemo } from 'react'
import { TrendingUp } from 'lucide-react'
import type { Knight } from '../../hooks/useFleet'
import { useUsage } from '../../hooks/useUsage'
import { group, isSuccess, usageSeries, usageWindow } from '../../lib/usage'
import { TrendChart } from '../TrendChart'

const DAYS = 7
const count = (v: number) => String(Math.round(v))

/** Tasks by outcome per day for one knight, from the table's usage records. Renders nothing when usage is not available. */
export function KnightUsageSection({ knight, now = Date.now() }: { knight: Knight; now?: number }) {
  const w = useMemo(() => usageWindow(DAYS, now), [now])
  const { data, loading, error, unavailable } = useUsage(w, { table: knight.table, knight: knight.name, groupBy: ['status'] })
  const series = useMemo(
    () => usageSeries(data, w, (r) => r.tasks ?? 0, (r) => (isSuccess(group('status')(r)) ? 'Succeeded' : group('status')(r))),
    [data, w],
  )
  if (unavailable) return null
  return (
    <div>
      <h3 className="text-sm font-medium text-gray-400 flex items-center gap-2 mb-3">
        <TrendingUp className="w-4 h-4" />
        Tasks per day, by outcome
      </h3>
      <TrendChart title="Tasks by outcome" series={series} start={w.days[0]} end={w.end} step={86400} format={count}
        empty={loading ? 'Loading…' : error ? 'Could not load this chart' : 'No usage records in this range'} />
    </div>
  )
}
