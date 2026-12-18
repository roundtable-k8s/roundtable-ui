import { FOCUS_RING } from '../lib/activatable'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Skull, RotateCcw } from 'lucide-react'
import { Drawer, Modal, EmptyState, ErrorBanner, Spinner, Button, DataTable } from './ui'
import { UntrustedText } from './UntrustedText'
import { TraceLink } from './TraceLink'
import { formatTimestampOrDate } from '../lib/format'
import { sanitizeText } from '../lib/untrusted'
import { ApiError } from '../lib/api'
import { errorExcerpt, deadLetterTime, isChainOwned, type DeadLetter, type RetryResult } from '../lib/deadLetters'

/** How many earlier attempts the drawer follows back from the selected entry. */
const MAX_EARLIER_ATTEMPTS = 3

interface Props {
  entries: DeadLetter[]
  loading?: boolean
  error?: string | null
  /** Retries the entry; resolves with the new task. force = retry outside the chain. */
  onRetry: (entry: DeadLetter, force: boolean) => Promise<RetryResult>
  /** Loads one entry including its original task payload. */
  onLoadDetail: (entry: DeadLetter) => Promise<DeadLetter>
  /** Loads the dead-letter entry of one task (used for earlier attempts). */
  onLoadEntry: (taskId: string, table?: string, signal?: AbortSignal) => Promise<DeadLetter>
}

// Stryker disable next-line ObjectLiteral: colours only, nothing a user reads
const stateStyle: Record<string, string> = {
  // Stryker disable next-line StringLiteral: badge colours only
  open: 'bg-red-500/20 text-red-300',
  // Stryker disable next-line StringLiteral: badge colours only
  retried: 'bg-blue-500/20 text-blue-300',
  // Stryker disable next-line StringLiteral: badge colours only
  resolved: 'bg-gray-500/20 text-gray-400',
}

// Stryker disable next-line StringLiteral: the key is only an identity for Maps and React keys; the mutated parts still differ per taskId
const entryKey = (d: DeadLetter) => `${d.table ?? ''}/${d.taskId}`

export function DeadLettersView({ entries, loading, error, onRetry, onLoadDetail, onLoadEntry }: Props) {
  // Stryker disable next-line StringLiteral: a stale initial selection is normalised to '' by the effects below, so the initial value is unobservable
  const [knightSel, setKnight] = useState('')
  // Stryker disable next-line StringLiteral: as above
  const [reasonSel, setReason] = useState('')
  const [selected, setSelected] = useState<DeadLetter | null>(null)
  const [detail, setDetail] = useState<DeadLetter | null>(null)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<DeadLetter | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [retried, setRetried] = useState<Record<string, RetryResult>>({})
  const [retryError, setRetryError] = useState<string | null>(null)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [bulkConfirm, setBulkConfirm] = useState(false)
  const [bulk, setBulk] = useState<{ running: boolean; done: number; failed: number; total: number } | null>(null)
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  // Stryker disable next-line ArrayDeclaration: the effect below resets this before the drawer, the only reader, can render
  const [earlier, setEarlier] = useState<DeadLetter[]>([])
  const [earlierError, setEarlierError] = useState<string | null>(null)

  // Keep the latest loader in a ref so a new callback identity on re-render does not refetch.
  const loadEntryRef = useRef(onLoadEntry)
  loadEntryRef.current = onLoadEntry
  const onRetryRef = useRef(onRetry)
  onRetryRef.current = onRetry
  // Set on unmount so a running bulk retry stops adding new retries.
  // Stryker disable next-line BooleanLiteral: the effect below sets it to false on mount anyway
  const unmounted = useRef(false)
  // Stryker disable ArrayDeclaration: re-arming the flag on every render has the same effect as once
  useEffect(() => {
    unmounted.current = false
    return () => { unmounted.current = true }
  }, [])
  // Stryker restore ArrayDeclaration

  // Earlier attempts of the selected entry, following retryOf at most MAX_EARLIER_ATTEMPTS steps.
  // Runs once per selection; a 404 (entry expired from the store) just ends the walk.
  const selectedKey = selected ? entryKey(selected) : null
  const selectedRetryOf = selected?.retryOf
  const selectedTable = selected?.table
  useEffect(() => {
    setEarlier([])
    setEarlierError(null)
    // Stryker disable next-line ConditionalExpression: without it the walk starts with no id, finds nothing and sets the same empty list
    if (!selectedRetryOf) return
    // Aborting on cleanup cancels the in-flight request, so a stale walk stops fetching.
    const ac = new AbortController()
    const walk = async () => {
      const found: DeadLetter[] = []
      let next: string | undefined = selectedRetryOf
      while (next && found.length < MAX_EARLIER_ATTEMPTS) {
        try {
          const prev = await loadEntryRef.current(next, selectedTable, ac.signal)
          if (ac.signal.aborted) return
          found.push(prev)
          next = prev.retryOf
        } catch (err) {
          if (ac.signal.aborted) return
          if (!(err instanceof ApiError && err.status === 404)) {
            setEarlierError(err instanceof Error ? err.message : 'failed to load')
          }
          break
        }
      }
      // Stryker disable next-line ConditionalExpression: every abort is already caught right after each await, so the walk cannot be aborted here
      if (!ac.signal.aborted) setEarlier(found.reverse())
    }
    void walk()
    return () => ac.abort()
  }, [selectedKey, selectedRetryOf, selectedTable])

  const knights = useMemo(() => [...new Set(entries.map((e) => e.knight))].sort(), [entries])
  const reasons = useMemo(() => [...new Set(entries.map((e) => e.reason))].sort(), [entries])
  // A selection whose option vanished (a refresh dropped its last row) counts as "All".
  const knight = knights.includes(knightSel) ? knightSel : ''
  const reason = reasons.includes(reasonSel) ? reasonSel : ''
  // Stryker disable next-line ConditionalExpression: equivalent; setting state to its current value is a no-op
  useEffect(() => { if (knightSel !== knight) setKnight(knight) }, [knightSel, knight])
  // Stryker disable next-line ConditionalExpression: equivalent; setting state to its current value is a no-op
  useEffect(() => { if (reasonSel !== reason) setReason(reason) }, [reasonSel, reason])
  const rows = entries.filter((e) => (!knight || e.knight === knight) && (!reason || e.reason === reason))

  const selectable = (e: DeadLetter) => e.state === 'open' && !isChainOwned(e) && !retried[entryKey(e)]
  const selectableRows = rows.filter(selectable)
  // Only rows that are still shown and selectable count, so a filter change drops hidden picks.
  const picked = selectableRows.filter((e) => checked.has(entryKey(e)))
  const allPicked = selectableRows.length > 0 && picked.length === selectableRows.length
  const bulkRunning = !!bulk?.running

  const toggle = (e: DeadLetter) => setChecked((c) => {
    const n = new Set(c)
    const k = entryKey(e)
    if (n.has(k)) n.delete(k); else n.add(k)
    return n
  })
  const toggleAll = () => setChecked((c) => {
    const n = new Set(c)
    for (const e of selectableRows) { if (allPicked) n.delete(entryKey(e)); else n.add(entryKey(e)) }
    return n
  })

  const runBulk = async () => {
    const batch = picked
    setBulkConfirm(false)
    setRetryError(null)
    setBulk({ running: true, done: 0, failed: 0, total: batch.length })
    let done = 0
    let failed = 0
    for (const e of batch) {
      // Stryker disable next-line ConditionalExpression: the checks after each await already stop the loop, so this one is never the first to fire
      if (unmounted.current) return
      const key = entryKey(e)
      setPending(key)
      try {
        const res = await onRetryRef.current(e, false)
        done++
        // Stryker disable next-line ConditionalExpression: only guards state setters, which are no-ops after unmount; the loop is stopped by the later checks
        if (unmounted.current) return
        setRetried((r) => ({ ...r, [key]: res }))
        setRowErrors((r) => { const { [key]: _, ...rest } = r; return rest })
      } catch (err) {
        failed++
        // Stryker disable next-line ConditionalExpression: only guards state setters, which are no-ops after unmount; the loop is stopped by the later checks
        if (unmounted.current) return
        setRowErrors((r) => ({ ...r, [key]: err instanceof Error ? err.message : 'retry failed' }))
      }
      // Stryker disable next-line ConditionalExpression: the next iteration's first check and the state setters make this one invisible after unmount
      if (unmounted.current) return
      setBulk({ running: true, done, failed, total: batch.length })
    }
    setPending(null)
    setChecked((c) => { const n = new Set(c); for (const e of batch) n.delete(entryKey(e)); return n })
    setBulk({ running: false, done, failed, total: batch.length })
  }

  // Stryker disable next-line StringLiteral: any value no entry key can equal works as the initial one
  const openKey = useRef('')
  const open = (e: DeadLetter) => {
    const key = entryKey(e)
    openKey.current = key
    setSelected(e)
    setDetail(null)
    setDetailError(null)
    onLoadDetail(e)
      .then((d) => { if (openKey.current === key) setDetail(d) })
      .catch((err) => { if (openKey.current === key) setDetailError(err instanceof Error ? err.message : 'failed to load') })
  }

  const retry = async (e: DeadLetter, force: boolean) => {
    const key = entryKey(e)
    // Stryker disable next-line ConditionalExpression: a backstop; the Retry button is disabled for a pending row and during a bulk run, so a click cannot reach it
    if (pending === key || bulkRunning) return
    setPending(key)
    setRetryError(null)
    try {
      const res = await onRetry(e, force)
      setRetried((r) => ({ ...r, [key]: res }))
      // A stale bulk "Retry failed" for this row must not sit beside the new "Retried as" link.
      setRowErrors((r) => { const { [key]: _, ...rest } = r; return rest })
    } catch (err) {
      setRetryError(err instanceof Error ? err.message : 'retry failed')
    } finally {
      setPending(null)
    }
  }

  const retryButton = (e: DeadLetter) => {
    const key = entryKey(e)
    const chain = isChainOwned(e)
    const done = retried[key]
    if (done) {
      return <Link className="text-roundtable-gold hover:underline text-sm" to={`/live?task=${encodeURIComponent(done.taskId)}`}>Retried as {done.taskId}</Link>
    }
    if (e.state !== 'open') return null
    return (
      <Button
        tone="gold"
        disabled={pending === key || bulkRunning}
        onClick={(ev) => { ev.stopPropagation(); chain ? setConfirming(e) : retry(e, false) }}
        icon={<RotateCcw className="w-3.5 h-3.5" />}
      >
        {pending === key ? 'Retrying…' : chain ? 'Retry outside the chain' : 'Retry'}
      </Button>
    )
  }

  return (
    <div>
      {error && <div className="mb-4"><ErrorBanner>{error}</ErrorBanner></div>}
      {retryError && <div className="mb-4"><ErrorBanner>Retry failed: {sanitizeText(retryError)}</ErrorBanner></div>}

      {bulk && (
        <p className="mb-4 text-sm text-gray-300" role="status" data-testid="bulk-summary">
          {/* Stryker disable next-line MethodExpression: the clamp only matters in a state that is batched away and never rendered (last row done, loop over) */}
          {bulk.running ? `Retrying ${Math.min(bulk.done + bulk.failed + 1, bulk.total)} of ${bulk.total}…` : `Retried ${bulk.done}, failed ${bulk.failed}`}
        </p>
      )}

      <div className="flex flex-wrap gap-4 mb-4 items-end">
        <div className="min-w-0 max-w-full">
          <label htmlFor="dl-knight" className="text-sm text-gray-400 mb-1 block">Knight</label>
          <select id="dl-knight" value={knight} onChange={(e) => setKnight(e.target.value)}
            className="max-w-full bg-roundtable-navy border border-roundtable-steel rounded-lg px-3 py-2 text-white">
            <option value="">All knights</option>
            {knights.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </div>
        <div className="min-w-0 max-w-full">
          <label htmlFor="dl-reason" className="text-sm text-gray-400 mb-1 block">Reason</label>
          <select id="dl-reason" value={reason} onChange={(e) => setReason(e.target.value)}
            className="max-w-full bg-roundtable-navy border border-roundtable-steel rounded-lg px-3 py-2 text-white">
            <option value="">All reasons</option>
            {reasons.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
        {picked.length > 0 && (
        <Button tone="gold" disabled={bulkRunning} onClick={() => setBulkConfirm(true)} icon={<RotateCcw className="w-3.5 h-3.5" />}>
          Retry {picked.length} selected
        </Button>
        )}
      </div>

      {loading && entries.length === 0 ? (
        <div className="flex justify-center py-12"><Spinner /></div>
      ) : rows.length === 0 && error &&
        // Stryker disable next-line ConditionalExpression: equivalent mutant; rows is a filter of entries, so entries.length === 0 already implies rows.length === 0
        entries.length === 0 ? null : rows.length === 0 ? (
        <EmptyState icon={Skull} title="No failed or lost tasks" sub="Tasks that fail or go missing show up here." />
      ) : (
        <DataTable label="Dead letters" testId="dead-letters" density="compact" columns={[
          // Stryker disable next-line StringLiteral: column keys are React identity only, never rendered
          { key: 'select',
            // Stryker disable next-line StringLiteral: width class name only
            className: 'w-8', header: (
            <input type="checkbox" aria-label="Select all shown" checked={allPicked} disabled={selectableRows.length === 0 || bulkRunning}
              onChange={toggleAll} />
          ) },
          // Stryker disable next-line StringLiteral: column key is React identity only, never rendered
          { key: 'time',
            header: 'Time' },
          // Stryker disable next-line StringLiteral: column key is React identity only, never rendered
          { key: 'knight',
            header: 'Knight' },
          // Stryker disable next-line StringLiteral: column key is React identity only, never rendered
          { key: 'reason',
            header: 'Reason' },
          // Stryker disable next-line StringLiteral: column key is React identity only, never rendered
          { key: 'error',
            header: 'Error' },
          // Stryker disable next-line StringLiteral: column key is React identity only, never rendered
          { key: 'attempt',
            header: 'Attempt' },
          // Stryker disable next-line StringLiteral: column key is React identity only, never rendered
          { key: 'chain',
            header: 'Chain / step' },
          // Stryker disable next-line StringLiteral: column key is React identity only, never rendered
          { key: 'state',
            header: 'State' },
          // Stryker disable next-line StringLiteral: column key is React identity only, never rendered
          { key: 'actions',
            header: <span className="sr-only">Actions</span> },
        ]}>
              {rows.map((e) => (
                <tr key={entryKey(e)} data-testid="dead-letter-row" onClick={() => open(e)}
                  // Stryker disable next-line StringLiteral: class names only
                  className={`border-b border-roundtable-steel/50 last:border-0 cursor-pointer hover:bg-roundtable-steel/30`}>
                  <td className="px-3 py-2" onClick={(ev) => ev.stopPropagation()}>
                    {selectable(e) && (
                      <input type="checkbox" aria-label={`Select ${e.taskId}`} checked={checked.has(entryKey(e))} disabled={bulkRunning}
                        onChange={() => toggle(e)} />
                    )}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-gray-300">
                    {/* The row opens on click for the mouse; this button is its keyboard and screen-reader entry (a row that is itself a button cannot hold the checkbox and Retry). */}
                    {/* eslint-disable-next-line no-restricted-syntax -- a text-sized row entry, not a styled Button */}
                    <button type="button" aria-label={`Open dead letter ${e.taskId}`}
                      // Stryker disable next-line StringLiteral: class names only
                      className={`${FOCUS_RING} rounded text-left`}>
                      {formatTimestampOrDate(deadLetterTime(e))}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-white">{e.knight}</td>
                  <td className="px-3 py-2 text-gray-300">{e.reason}</td>
                  <td className="px-3 py-2 text-gray-400 max-w-xs truncate">{sanitizeText(errorExcerpt(e.error))}</td>
                  <td className="px-3 py-2 text-gray-300">{e.attempt}</td>
                  <td className="px-3 py-2 text-gray-300">{e.chainName ? `${e.chainName}${e.stepName ? ` / ${e.stepName}` : ''}` : '—'}</td>
                  <td className="px-3 py-2">
                    <span
                      // Stryker disable next-line StringLiteral,LogicalOperator: badge classes only; the fallback just picks a colour
                      className={`px-2 py-0.5 rounded text-xs ${stateStyle[e.state] ?? stateStyle.resolved}`}>{e.state}</span>
                    {e.state === 'resolved' && <div className="text-xs text-gray-400 mt-1">A later success arrived</div>}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {retryButton(e)}
                    {rowErrors[entryKey(e)] && <div className="text-xs text-red-400 mt-1" role="alert">Retry failed: {sanitizeText(rowErrors[entryKey(e)])}</div>}
                  </td>
                </tr>
              ))}
        </DataTable>
      )}

      {selected && (
        <Drawer onClose={() => setSelected(null)} label={`Dead letter ${selected.taskId}`}>
          <div className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white break-all">{selected.taskId}</h2>
              <Button tone="ghost" onClick={() => setSelected(null)}>Close</Button>
            </div>
            <dl className="grid grid-cols-2 gap-2 text-sm text-gray-300">
              <dt className="text-gray-400">Knight</dt><dd>{selected.knight}</dd>
              <dt className="text-gray-400">Reason</dt><dd>{selected.reason}</dd>
              <dt className="text-gray-400">State</dt><dd>{selected.state}</dd>
              <dt className="text-gray-400">Attempt</dt><dd>{selected.attempt}</dd>
              {selected.chainName && <><dt className="text-gray-400">Chain</dt><dd>{selected.chainName}{selected.stepName ? ` / ${selected.stepName}` : ''}</dd></>}
              {selected.retriedAs && <><dt className="text-gray-400">Retried as</dt><dd><Link className="text-roundtable-gold hover:underline" to={`/live?task=${encodeURIComponent(selected.retriedAs)}`}>{selected.retriedAs}</Link></dd></>}
            </dl>
            {earlier.length > 0 && (
              <div data-testid="earlier-attempts">
                <h3 className="text-sm text-gray-400 mb-2">Earlier attempts</h3>
                <ol className="space-y-2 text-sm text-gray-300">
                  {earlier.map((p) => (
                    <li key={entryKey(p)} className="flex flex-wrap gap-x-2">
                      <span className="text-gray-400">Attempt {p.attempt}:</span>
                      <span>{p.reason}</span>
                      {errorExcerpt(p.error) && <UntrustedText as="span" text={errorExcerpt(p.error)} className="text-gray-400 break-all" />}
                    </li>
                  ))}
                </ol>
              </div>
            )}
            {earlierError && <p className="text-sm text-gray-400">Earlier attempts could not be loaded: {sanitizeText(earlierError)}</p>}
            {selected.state === 'resolved' && <p className="text-sm text-gray-400">A later success arrived for this task.</p>}
            <div>{retryButton(selected)}</div>
            <TraceLink traceId={selected.traceId} />
            <h3 className="text-sm text-gray-400">Error</h3>
            <UntrustedText text={detail?.error ?? selected.error ?? '(none)'} className="bg-roundtable-navy rounded-lg p-3 text-xs text-red-300 whitespace-pre-wrap break-words" />
            <h3 className="text-sm text-gray-400">Original task</h3>
            {detailError ? <ErrorBanner>{detailError}</ErrorBanner>
              : !detail ? <Spinner size="sm" />
              : <UntrustedText text={detail.task?.task ?? '(no payload)'} className="bg-roundtable-navy rounded-lg p-3 text-xs text-gray-200 whitespace-pre-wrap break-words" />}
          </div>
        </Drawer>
      )}

      {bulkConfirm && (
        <Modal title="Retry selected tasks?" onClose={() => setBulkConfirm(false)}>
          <div className="p-6 space-y-4">
            <p className="text-gray-300 text-sm">
              Retry {picked.length} task{picked.length === 1 ? '' : 's'} one after another for: {[...new Set(picked.map((e) => e.knight))].sort().join(', ')}.
            </p>
            <div className="flex justify-end gap-2">
              <Button tone="ghost" onClick={() => setBulkConfirm(false)}>Cancel</Button>
              <Button tone="solid" onClick={() => { void runBulk() }}>Retry {picked.length}</Button>
            </div>
          </div>
        </Modal>
      )}

      {confirming && (
        <Modal title="Retry outside the chain?" onClose={() => setConfirming(null)}>
          <div className="p-6 space-y-4">
            <p className="text-gray-300 text-sm">
              {confirming.taskId} is a step of chain <b>{confirming.chainName}</b>. Retrying it on its own runs the step again, but the chain does not continue.
            </p>
            <div className="flex justify-end gap-2">
              <Button tone="ghost" onClick={() => setConfirming(null)}>Cancel</Button>
              <Button tone="solid" onClick={() => { const e = confirming; setConfirming(null); retry(e, true) }}>Retry outside the chain</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
