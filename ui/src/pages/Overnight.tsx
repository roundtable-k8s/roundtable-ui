import { useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Moon } from 'lucide-react'
import { usePolledFetch } from '../hooks/usePolledFetch'
import { useDeadLetters } from '../hooks/useDeadLetters'
import { PageHeader, RefreshButton, StatCard, ErrorBanner, Spinner, Badge } from '../components/ui'
import { useTableFilter } from '../hooks/useTableFilter'
import { inTable, withTable } from '../lib/tables'
import { useUrlParam } from '../hooks/useUrlParam'
import { CHAIN_LIST_LIMIT, truncationNote } from '../lib/chainTotal'
import { deadLetterTime, errorExcerpt, type DeadLetter } from '../lib/deadLetters'
import { NOTIONAL_HINT } from '../lib/cost'
import { formatCost, formatTimestampOrDate } from '../lib/format'
import { DEFAULT_SINCE, SINCE_PRESETS, resolveSince, summarise } from '../lib/overnight'
import { outcomeTone, outcomeLabel, scheduleLink, type Schedule } from '../lib/schedules'
import { sanitizeText } from '../lib/untrusted'
import type { Chain } from '../lib/types'
import { DEAD_LETTER_CAP } from '../hooks/useOpenDeadLetters'

const CHAINS_URL = `/api/chains?copies=include&limit=${CHAIN_LIST_LIMIT}`

interface Panel<T> { data: T | null; error: string | null }

/** datetime-local value (local time, no zone) for an epoch ms. */
function toLocalInput(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

export function OvernightPage() {
  const [since, setSince] = useUrlParam('since', DEFAULT_SINCE)
  const { table } = useTableFilter()
  // Each list loads once per table; Refresh reloads all three. Each panel keeps its last good
  // data and shows its own error (data stays null until the first answer: '—', not zero).
  const chainList = usePolledFetch<{ items: Chain[] | null; total: number | null } | null>(
    withTable(CHAINS_URL, table), 0, null, { withTotal: true })
  // Stryker disable next-line StringLiteral: '' and 'all' both mean every state (deadLettersUrl), so the request is the same
  const deadList = useDeadLetters('all')
  const scheduleList = usePolledFetch<{ schedules?: Schedule[] } | null>(withTable('/api/schedules', table), 0, null)
  const chains: Panel<Chain[]> & { total: number | null } = useMemo(() => ({
    data: chainList.data ? chainList.data.items ?? [] : null, error: chainList.error, total: chainList.data?.total ?? null,
  }), [chainList.data, chainList.error])
  const dead: Panel<DeadLetter[]> = useMemo(() => ({
    // Stryker disable next-line ArrayDeclaration: a stand-in item is never an open dead letter, so neither the list nor the cap note changes
    data: deadList.data ? (deadList.data.deadLetters ?? []).filter((x) => inTable(table, x.table)) : null, error: deadList.error,
  }), [deadList.data, deadList.error, table])
  const schedules: Panel<Schedule[]> = useMemo(() => ({
    // Stryker disable next-line ArrayDeclaration: a stand-in item has no lastRunAt, so summarise never lists it as fired
    data: scheduleList.data ? scheduleList.data.schedules ?? [] : null, error: scheduleList.error,
  }), [scheduleList.data, scheduleList.error])
  // Stryker disable next-line BooleanLiteral: while a refresh runs the polled store is loading too, so a wrong initial value is overwritten before it shows
  const [refreshing, setRefreshing] = useState(false)
  const loading = refreshing || chainList.loading || deadList.loading || scheduleList.loading
  // "Since" presets count back from when the lists were last loaded.
  const [mountedAt] = useState(() => Date.now())
  const loadedAt = Math.max(mountedAt, chainList.updatedAt ?? 0, deadList.updatedAt ?? 0, scheduleList.updatedAt ?? 0)
  const { refresh: refreshChains } = chainList
  const { refresh: refreshDead } = deadList
  const { refresh: refreshSchedules } = scheduleList
  const load = useCallback(async () => {
    // Stryker disable next-line BooleanLiteral: the polled store reports loading itself while the requests run, so this flag adds nothing visible during a refresh
    setRefreshing(true)
    try { await Promise.all([refreshChains(), refreshDead(), refreshSchedules()]) } finally { setRefreshing(false) }
  }, [refreshChains, refreshDead, refreshSchedules])

  const sinceMs = useMemo(() => resolveSince(since, loadedAt), [since, loadedAt])
  const isPreset = SINCE_PRESETS.some((p) => p.value === since)
  const s = useMemo(
    // Stryker disable next-line ArrayDeclaration: summarise drops any element that is not a chain, open dead letter or fired schedule, so a stand-in item changes nothing
    () => summarise({ chains: chains.data ?? [], deadLetters: dead.data ?? [], schedules: schedules.data ?? [] }, sinceMs),
    [chains.data, dead.data, schedules.data, sinceMs],
  )

  const chainCut = truncationNote(chains.data?.length ?? 0, chains.total)
  const deadCut = (dead.data?.length ?? 0) >= DEAD_LETTER_CAP
    ? `showing the newest ${DEAD_LETTER_CAP} (the list is capped, there may be more)` : null
  const dash = (v: number | string, data: unknown) => (data === null ? '—' : v)

  return (
    <div>
      <PageHeader icon={Moon} title="Overnight">
        <RefreshButton onClick={load} loading={loading} />
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-end gap-4">
        <div>
          <label htmlFor="ov-since" className="text-sm text-gray-400 mb-1 block">Since</label>
          <select id="ov-since" value={isPreset ? since : 'custom'}
            onChange={(e) => setSince(e.target.value === 'custom' ? toLocalInput(sinceMs) : e.target.value)}
            className="bg-roundtable-navy border border-roundtable-steel rounded-lg px-3 py-2 text-white">
            {SINCE_PRESETS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            <option value="custom">Custom time…</option>
          </select>
        </div>
        <div>
          <label htmlFor="ov-since-time" className="text-sm text-gray-400 mb-1 block">From</label>
          <input id="ov-since-time" type="datetime-local" value={toLocalInput(sinceMs)}
            onChange={(e) => e.target.value && setSince(e.target.value)}
            className="bg-roundtable-navy border border-roundtable-steel rounded-lg px-3 py-2 text-white" />
        </div>
      </div>

      {loading && !chains.data && !dead.data && !schedules.data && <Spinner />}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <StatCard label="Runs finished" value={dash(s.finished, chains.data)} />
        <StatCard label="Succeeded" value={dash(s.succeeded, chains.data)} color="text-green-400" />
        <StatCard label="Failed" value={dash(s.failed, chains.data)} color="text-red-400" />
        <StatCard label="Cost" value={dash(formatCost(s.spendUSD), chains.data)}
          detail={chains.data && s.notionalCostUSD > 0 ? `+ ${formatCost(s.notionalCostUSD)} notional` : undefined} />
      </div>
      {s.notionalCostUSD > 0 && <p className="mb-4 text-xs text-gray-400">{NOTIONAL_HINT}</p>}

      <section aria-label="Failed runs" className="mb-6">
        <h2 className="text-lg font-semibold text-white mb-2">Failed runs {chains.data && <span className="text-gray-400 text-sm">({s.failedRuns.length})</span>}</h2>
        {chains.error && <ErrorBanner>Chains: {chains.error}</ErrorBanner>}
        {chainCut && <p data-testid="chains-cut" className="text-sm text-yellow-400 mb-2">Chains: {chainCut}; older runs may be missing.</p>}
        {chains.data && s.failedRuns.length === 0 && <p className="text-sm text-gray-400">No failed runs in this window.</p>}
        <ul className="space-y-1">
          {s.failedRuns.map((c) => {
            // Stryker disable next-line StringLiteral: failedRuns only holds runs with a completionTime, so the empty branch is unreachable
            const finished = c.completionTime ? ` · ${formatTimestampOrDate(c.completionTime)}` : ''
            return (
            <li key={`${c.namespace}/${c.name}`} className="text-sm">
              <Link to={`/chains?chain=${encodeURIComponent(c.name)}`} className="text-roundtable-gold hover:underline">{c.name}</Link>
              <span className="text-gray-400"> · {c.phase}{finished}</span>
            </li>
            )
          })}
        </ul>
      </section>

      <section aria-label="Open dead letters" className="mb-6">
        <h2 className="text-lg font-semibold text-white mb-2">Open dead letters {dead.data && <span className="text-gray-400 text-sm">({s.openDeadLetters.length})</span>}</h2>
        {dead.error && <ErrorBanner>Dead letters: {dead.error}</ErrorBanner>}
        {deadCut && <p data-testid="dead-cut" className="text-sm text-yellow-400 mb-2">Dead letters: {deadCut}.</p>}
        {dead.data && s.openDeadLetters.length === 0 && <p className="text-sm text-gray-400">No open dead letters in this window.</p>}
        <ul className="space-y-1">
          {s.openDeadLetters.map((d) => (
            <li key={d.taskId} className="text-sm">
              <Link to="/failed" className="text-roundtable-gold hover:underline">{sanitizeText(d.knight)}</Link>
              <span className="text-gray-400"> · {sanitizeText(d.reason)} · {formatTimestampOrDate(deadLetterTime(d))}
                {d.error ? ` · ${sanitizeText(errorExcerpt(d.error))}` : ''}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Schedule firings" className="mb-6">
        <h2 className="text-lg font-semibold text-white mb-2">
          Schedule firings {schedules.data && <span className="text-gray-400 text-sm">({s.firedSchedules.length}, {s.failedSchedules.length} not succeeded)</span>}
        </h2>
        {schedules.error && <ErrorBanner>Schedules: {schedules.error}</ErrorBanner>}
        {schedules.data && s.firedSchedules.length === 0 && <p className="text-sm text-gray-400">No schedule fired in this window.</p>}
        <ul className="space-y-1">
          {s.firedSchedules.map((x) => {
            const outcome = x.lastResult?.outcome ?? 'unknown'
            // Stryker disable next-line StringLiteral: firedSchedules only holds schedules with a lastRunAt, so the empty branch is unreachable
            const lastRun = x.lastRunAt ? ` · ${formatTimestampOrDate(x.lastRunAt)}` : ''
            return (
              <li key={`${x.namespace}/${x.name}`} className="text-sm">
                <Link to={scheduleLink(x.namespace, x.name)} className="text-roundtable-gold hover:underline">{x.name}</Link>
                <Badge tone={outcomeTone(outcome)} className="ml-2">{outcomeLabel(outcome)}</Badge>
                <span className="text-gray-400">{lastRun}</span>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
