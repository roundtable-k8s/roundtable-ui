import { useCallback, useEffect, useMemo, useState } from 'react'
import { Skull } from 'lucide-react'
import { useTableFilter } from '../hooks/useTableFilter'
import { useUrlParam } from '../hooks/useUrlParam'
import { inTable } from '../lib/tables'
import { apiGet, apiPost } from '../lib/api'
import { PageHeader, RefreshButton } from '../components/ui'
import { DeadLettersView } from '../components/DeadLettersView'
import { countLabel } from '../lib/format'
import { DEAD_LETTER_CAP } from '../hooks/useOpenDeadLetters'
import { useDeadLetters, type DeadLetterList } from '../hooks/useDeadLetters'
import { DEAD_LETTERS_URL, deadLetterUrl, type DeadLetter, type RetryResult } from '../lib/deadLetters'

const STATES = ['all', 'open', 'retried', 'resolved'] as const
type StateFilter = (typeof STATES)[number]

export function FailedTasksPage() {
  const { table } = useTableFilter()
  const [stateParam, setState] = useUrlParam('state', 'all', STATES)
  const state = stateParam as StateFilter
  // Loaded once per state; Refresh and a retry reload it.
  const list = useDeadLetters(state)
  // The last successful answer and the state it was for: rows of another state stay on
  // screen (dimmed) while the new state loads and after a failed load.
  const [last, setLast] = useState<{ state: StateFilter; data: DeadLetterList } | null>(null)
  useEffect(() => { if (list.data) setLast({ state, data: list.data }) }, [list.data, state])
  const shownData = list.data ?? last?.data ?? null
  const all = useMemo(() => shownData?.deadLetters ?? [], [shownData])
  const total = typeof shownData?.total === 'number' ? shownData.total : undefined
  // The state the rows on screen were loaded for; differs from `state` while a new response is pending.
  const loadedState: StateFilter = list.data ? state : last?.state ?? 'all'
  const [refreshing, setRefreshing] = useState(false)
  const loading = refreshing || list.loading
  const error = list.error
  // Rows of another state stay dimmed while loading and after a failed load.
  const stale = loadedState !== state && (loading || error !== null)

  // The gateway list has no table filter, so narrow at render time from the raw list.
  const entries = useMemo(() => all.filter((d) => inTable(table, d.table)), [all, table])

  const { refresh } = list
  const load = useCallback(async () => {
    setRefreshing(true)
    try { await refresh() } finally { setRefreshing(false) }
  }, [refresh])

  const shown = all.length
  const capped = (total !== undefined && total > shown) || (total === undefined && shown >= DEAD_LETTER_CAP)
  const capNote = capped
    ? `Showing the newest ${shown}${total !== undefined ? ` of ${total}` : ' (the list is capped, there may be more)'}. Narrow with the state filter to see the rest.`
    : null

  const onRetry = (d: DeadLetter, force: boolean) =>
    apiPost<RetryResult>(`${DEAD_LETTERS_URL}/${encodeURIComponent(d.taskId)}/retry`, { force, ...(d.table ? { table: d.table } : {}) })
      .then((res) => { load(); return res })

  return (
    <div>
      <PageHeader icon={Skull} title="Failed & lost" subtitle={(loading || error) && entries.length === 0 ? undefined : capped ? `${entries.length}+ failed tasks` : countLabel(entries.length, entries.length, 'failed tasks', 'failed task')}>
        <RefreshButton onClick={load} loading={loading} />
      </PageHeader>
      <div className="mb-4">
        <label htmlFor="dl-state" className="text-sm text-gray-400 mb-1 block">State</label>
        <select id="dl-state" value={state} onChange={(e) => setState(e.target.value)}
          className="bg-roundtable-navy border border-roundtable-steel rounded-lg px-3 py-2 text-white">
          {STATES.map((s) => <option key={s} value={s}>{s === 'all' ? 'All states' : s}</option>)}
        </select>
      </div>
      {capNote && <p data-testid="dead-letters-cap" className="mb-4 text-sm text-yellow-400">{capNote}</p>}
      {loadedState !== state && error !== null && !loading && (
        <p data-testid="dead-letters-stale" className="mb-2 text-sm text-yellow-400">Showing {loadedState === 'all' ? 'all states' : loadedState} from the last successful load.</p>
      )}
      <div aria-busy={stale} className={stale ? 'opacity-50 transition-opacity' : undefined} data-testid="dead-letters-rows">
        <DeadLettersView
          entries={entries}
          loading={loading}
          error={error}
          onRetry={onRetry}
          onLoadDetail={(d) => apiGet<DeadLetter>(deadLetterUrl(d))}
          onLoadEntry={(taskId, table, signal) => apiGet<DeadLetter>(deadLetterUrl({ taskId, table }), { signal })}
        />
      </div>
    </div>
  )
}
