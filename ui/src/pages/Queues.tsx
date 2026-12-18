import { useMemo, useState } from 'react'
import { Inbox, AlertTriangle, Clock, ExternalLink } from 'lucide-react'
import { usePolledFetch } from '../hooks/usePolledFetch'
import { useTableFilter } from '../hooks/useTableFilter'
import { withTable } from '../lib/tables'
import { PageHeader, RefreshButton, ListState, TableBadge, DataTable } from '../components/ui'
import { QueueSparkline } from '../components/QueueSparkline'
import { RangePicker } from '../components/RangePicker'
import { useHistoryIndex, useHistorySeries } from '../hooks/useHistory'
import { historyWindow } from '../lib/history'
import {
  OLDEST_WAIT_WARN_SECONDS,
  RING_SECONDS,
  promQueueHistory,
  RING_RANGES,
  queueRangeOptions,
  ringCovers,
  shortWindow,
  formatWait,
  latestMaxReplicas,
  queueWarnings,
  safeExternalUrl,
  type KnightQueue,
  type KnightQueueHistory,
  type QueueWarning,
} from '../lib/queues'

const QUEUES_URL = '/api/queues'

function WarningBadge({ w }: { w: QueueWarning }) {
  const Icon = w.kind === 'oldest-wait' ? Clock : AlertTriangle
  const cls = w.kind === 'saturated'
  // Stryker disable next-line StringLiteral: colour classes only; the colour test checks the family
    ? 'bg-red-500/10 text-red-300 border-red-500/30'
  // Stryker disable next-line StringLiteral: colour classes only
    : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
  return (
    <span
    // Stryker disable next-line StringLiteral: layout classes only
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs whitespace-nowrap ${cls}`}
      title={w.detail}
      data-testid={`warning-${w.kind}`}
    >
      <Icon className="w-3 h-3" aria-hidden />
      {w.label}
    </span>
  )
}

export function QueuesTable({ queues, history, showTable = false, historyHeader = 'Last hour' }: {
  showTable?: boolean
  historyHeader?: string
  queues: KnightQueue[]
  history: KnightQueueHistory[]
}) {
  const byKnight = useMemo(() => new Map(history.map(h => [h.knight, h])), [history])

  return (
    <DataTable label="Queues" columns={[
      {
        // Stryker disable next-line StringLiteral: React key only, never shown
        key: 'knight',
        header: 'Knight',
      },
      {
        // Stryker disable next-line StringLiteral: React key only, never shown
        key: 'pending',
        header: 'Pending', align: 'right',
      },
      {
        // Stryker disable next-line StringLiteral: React key only, never shown
        key: 'ack-pending',
        header: 'Ack pending', align: 'right',
      },
      {
        // Stryker disable next-line StringLiteral: React key only, never shown
        key: 'redelivered',
        header: 'Redelivered', align: 'right',
      },
      {
        // Stryker disable next-line StringLiteral: React key only, never shown
        key: 'oldest-wait',
        header: 'Oldest wait', align: 'right',
      },
      {
        // Stryker disable next-line StringLiteral: React key only, never shown
        key: 'free-slots',
        header: 'Free slots', align: 'right',
      },
      {
        // Stryker disable next-line StringLiteral: React key only, never shown
        key: 'replicas',
        header: 'Replicas', align: 'right',
      },
      {
        // Stryker disable next-line StringLiteral: React key only, never shown
        key: 'last-hour',
        header: historyHeader,
      },
    ]}>
          {queues.map(q => {
            const h = byKnight.get(q.knight)
            const max = latestMaxReplicas(h)
            const warnings = queueWarnings(q, max)
            const grafana = safeExternalUrl(h?.grafanaUrl)
            const unavailable = !q.consumerFound || !!q.error
            return (
              <tr key={q.knight} className="border-b border-roundtable-steel/50 last:border-0 align-top" data-testid={`queue-row-${q.knight}`}>
                <td className="px-4 py-3">
                  <div className="font-medium text-white">{q.knight} {showTable && <TableBadge table={q.table} />}</div>
                  <div className="text-xs text-gray-400 font-mono">{q.consumer}</div>
                  {q.error && <div className="text-xs text-red-400 mt-1">{q.error}</div>}
                  {!q.error && !q.consumerFound && <div className="text-xs text-gray-400 mt-1">No consumer yet</div>}
                  {warnings.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-2">
                      {warnings.map(w => <WarningBadge key={w.kind} w={w} />)}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-gray-200">{unavailable ? '—' : q.pending}</td>
                <td className="px-4 py-3 text-right tabular-nums text-gray-200">{unavailable ? '—' : q.ackPending}</td>
                <td className="px-4 py-3 text-right tabular-nums text-gray-200">{unavailable ? '—' : q.redelivered}</td>
                <td className="px-4 py-3 text-right tabular-nums text-gray-200" title={q.oldestPendingAt}>
                  {unavailable ? '—' : formatWait(q.oldestWaitSeconds)}
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-gray-200">
                  {q.freeSlots}
                  <span className="text-gray-400"> / {q.concurrency * q.readyReplicas}</span>
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-gray-200" title={`${q.readyReplicas} ready of ${q.replicas}`}>
                  {q.replicas}
                  <span className="text-gray-400"> / {max ?? '—'}</span>
                </td>
                <td className="px-4 py-3">
                  {h ? (
                    <QueueSparkline knight={q.knight} samples={h.samples} events={h.events} />
                  ) : (
                    <span className="text-xs text-gray-400">No history</span>
                  )}
                  {grafana && (
                    <a
                      href={grafana}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-xs text-roundtable-gold hover:underline"
                    >
                      Grafana <ExternalLink className="w-3 h-3" aria-hidden />
                    </a>
                  )}
                </td>
              </tr>
            )
          })}
    </DataTable>
  )
}

export function QueuesPage() {
  const { table } = useTableFilter()
  const { data: queues, loading, error, updatedAt, refresh } = usePolledFetch<KnightQueue[]>(withTable(QUEUES_URL, table), 5000, [])
  const { index } = useHistoryIndex()
  const options = useMemo(() => queueRangeOptions(index), [index])
  // Stryker disable next-line StringLiteral: an unknown key falls back to options[0], which is the same 1 hour range
  const [rangeKey, setRangeKey] = useState('1h')
  const range = options.find(o => o.key === rangeKey) ?? options[0]

  // The ring answers ranges inside its 6 h window; a longer range only needs it for scale events.
  const ringUrl = range.seconds <= RING_SECONDS ? `/api/queues/history?since=${range.key}` : '/api/queues/history'
  const { data: ring, error: historyError, updatedAt: ringAt, refresh: refreshHistory } = usePolledFetch<KnightQueueHistory[]>(ringUrl, 15000, [])

  // Prometheus answers longer ranges, and any range the ring does not yet reach back over (after a restart).
  const promListed = options.length > RING_RANGES.length
  const usePrometheus = promListed && (range.seconds > RING_SECONDS || ((ringAt != null || !!historyError) && !ringCovers(ring, range.seconds, Date.now())))
  const win = useMemo(
    () => (usePrometheus && index
      ? (range.seconds > RING_SECONDS ? historyWindow(range, Date.now(), index.limits) : shortWindow(range, Date.now(), index.limits))
      : null),
    [usePrometheus, index, range],
  )
  const tableOpts = { table: table || undefined }
  const pending = useHistorySeries(win ? 'queue-pending' : null, win, tableOpts)
  const ackPending = useHistorySeries(win ? 'queue-ack-pending' : null, win, tableOpts)
  const redelivered = useHistorySeries(win ? 'queue-redelivered' : null, win, tableOpts)
  const replicas = useHistorySeries(win ? 'knight-replicas' : null, win, tableOpts)
  const readyReplicas = useHistorySeries(win ? 'knight-ready-replicas' : null, win, tableOpts)
  const promFailed = pending.error ?? replicas.error
  const promReady = !!win && !!replicas.data
  const history = useMemo(
    // Stryker disable next-line LogicalOperator: promReady implies win, so && and || agree
    () => (win && promReady
      ? promQueueHistory(
        { pending: pending.data, ackPending: ackPending.data, redelivered: redelivered.data, replicas: replicas.data, readyReplicas: readyReplicas.data },
        ring, win.step)
      : ring),
    [win, promReady, pending.data, ackPending.data, redelivered.data, replicas.data, readyReplicas.data, ring],
  )

  const totals = useMemo(() => ({
    pending: queues.reduce((n, q) => n + (q.consumerFound ? q.pending : 0), 0),
    ackPending: queues.reduce((n, q) => n + (q.consumerFound ? q.ackPending : 0), 0),
    oldest: Math.max(0, ...queues.map(q => q.oldestWaitSeconds || 0)),
  }), [queues])

  // Stryker disable next-line ConditionalExpression,EqualityOperator: options always holds the two ring ranges, so a one-option picker cannot occur
  const showPicker = options.length > 1

  return (
    <div>
      <PageHeader
        icon={Inbox}
        title="Queues"
        subtitle={queues.length === 0 && (loading || error)
          ? `Tasks waiting per knight · ${loading ? '…' : '—'} pending · ${loading ? '…' : '—'} in flight`
          : `Tasks waiting per knight · ${totals.pending} pending · ${totals.ackPending} in flight · oldest ${formatWait(totals.oldest)}`}
      >
        <RefreshButton onClick={() => { refresh(); refreshHistory() }} loading={loading} updatedAt={updatedAt} />
      </PageHeader>

      {showPicker && (
        <div className="mb-4 flex items-center gap-2">
          <span className="text-xs text-gray-400">History</span>
          <RangePicker options={options} value={range.key} onChange={setRangeKey} label="History range" />
        </div>
      )}

      {historyError && !error && (
        <p className="mb-4 text-xs text-gray-400">Scaling history unavailable: {historyError}</p>
      )}
      {promFailed && !error && (
        <p className="mb-4 text-xs text-gray-400">Long-range history unavailable: {promFailed}</p>
      )}

      <ListState loading={loading} error={error} count={queues.length} what="queues" icon={Inbox} onRetry={refresh}
        emptyTitle="No knight queues found.">
        <QueuesTable queues={queues} history={history} showTable={!table} historyHeader={range.key === '1h' ? 'Last hour' : `Last ${range.label}`} />
      </ListState>

      <p className="mt-3 text-xs text-gray-400">
        Warnings: oldest wait over {formatWait(OLDEST_WAIT_WARN_SECONDS)}, or tasks pending with no free slots while replicas are at max.
        {promListed
          ? 'Ranges up to 6 h come from the API\'s in-memory samples (every 15 s); longer ranges, and ranges the API has not yet been running for, come from Prometheus. Scale events marked "derived" are inferred from replica changes.'
          : 'History is sampled every 15 s and kept in memory for 6 h.'}
      </p>
    </div>
  )
}
