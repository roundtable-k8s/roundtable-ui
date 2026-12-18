import { useMemo, useState } from 'react'
import { TrendingUp } from 'lucide-react'
import { useHistoryIndex, useHistorySeries } from '../hooks/useHistory'
import { historyWindow, labelSeries, queryListed, rangeOptions, type HistoryOpts } from '../lib/history'
import { RangePicker } from './RangePicker'
import { TrendChart } from './TrendChart'
import type { Trigger } from '../lib/triggers'

const count = (v: number) => String(Math.round(v * 10) / 10)

interface ChartSpec {
  title: string
  query: string
  label: string
  opts: HistoryOpts
}

/**
 * Daily counter charts from the history endpoints. Each chart is shown only when its query is listed as
 * available, so with the operator metrics missing (or history not configured) this renders nothing.
 */
function DailyTrends({ heading, charts, now }: { heading: string; charts: ChartSpec[]; now: number }) {
  const { index } = useHistoryIndex()
  // Stryker disable next-line StringLiteral: an empty key matches no option, so the fallback is options[0], which is 7d (24h is filtered out below)
  const [rangeKey, setRangeKey] = useState('7d')
  const options = useMemo(() => rangeOptions(index?.limits).filter((o) => o.key !== '24h'), [index?.limits])
  const range = options.find((o) => o.key === rangeKey) ?? options[0]
  const win = useMemo(() => (index ? historyWindow(range, now, index.limits, true) : null), [index, range, now])
  const shown = charts.filter((c) => queryListed(index, c.query))
  // Stryker disable next-line ConditionalExpression,LogicalOperator: win is null only when index is, and the next line returns null without an index (queryListed is false), so these mutants behave alike
  if (!index || !win) return null
  if (shown.length === 0) return null
  return (
    <section aria-label={heading}>
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-lg font-semibold text-white flex items-center gap-2">
          <TrendingUp className="w-4 h-4" aria-hidden />
          {heading}
        </h2>
        <RangePicker options={options} value={range.key} onChange={setRangeKey} />
      </div>
      <div className="space-y-4 bg-roundtable-slate border border-roundtable-steel rounded-xl p-4">
        {shown.map((c) => <Chart key={c.title} spec={c} win={win} />)}
      </div>
    </section>
  )
}

function Chart({ spec, win }: { spec: ChartSpec; win: NonNullable<ReturnType<typeof historyWindow>> }) {
  const { data, loading, error } = useHistorySeries(spec.query, win, spec.opts)
  return (
    <TrendChart title={spec.title} series={labelSeries(data, spec.label)} start={win.from} end={win.to} step={win.step} format={count}
      empty={loading ? 'Loading…' : error ? 'Could not load this chart' : 'No data in this range'} />
  )
}

/** Firings per day by outcome, and how the runs ended, for one Trigger. */
export function TriggerTrends({ trigger, now = Date.now() }: { trigger: Trigger; now?: number }) {
  const base = { table: trigger.table }
  // A chain target's run outcomes are read from its chain (exact name); a knight or mission target's from the trigger.
  const runs: ChartSpec = trigger.targetKind === 'chain' && trigger.targetChain
    ? { title: 'Run outcomes per day', query: 'chain-runs', label: 'status', opts: { ...base, chain: trigger.targetChain } }
    : { title: 'Run outcomes per day', query: 'trigger-runs', label: 'outcome', opts: { ...base, trigger: trigger.name } }
  const charts: ChartSpec[] = [
    { title: 'Firings per day', query: 'trigger-firings', label: 'outcome', opts: { ...base, trigger: trigger.name } },
    runs,
  ]
  return <DailyTrends heading="Trends" charts={charts} now={now} />
}

/** Dead letters per day, by reason. */
export function DeadLetterTrends({ table, now = Date.now() }: { table?: string; now?: number }) {
  return <DailyTrends heading="Dead letters over time" now={now}
    charts={[{ title: 'Dead letters per day, by reason', query: 'dead-letters-by-reason', label: 'reason', opts: { table } }]} />
}
