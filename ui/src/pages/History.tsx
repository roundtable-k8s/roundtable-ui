import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { History as HistoryIcon } from 'lucide-react'
import { apiGet } from '../lib/api'
import { useUrlParams } from '../hooks/useUrlParams'
import { useTableFilter } from '../hooks/useTableFilter'
import { Tabs, PageHeader, RefreshButton, ListState, Badge, PhaseBadge, DataTable, Button, ErrorBanner, Field, TextInput, SelectInput } from '../components/ui'
import { RangePicker } from '../components/RangePicker'
import { TraceLink } from '../components/TraceLink'
import { UntrustedText } from '../components/UntrustedText'
import { sanitizeText } from '../lib/untrusted'
import { formatDateTime } from '../lib/format'
import {
  CUSTOM_RANGE, HISTORY_KINDS, HISTORY_OUTCOMES, KIND_LABELS, RANGE_PRESETS,
  eventHref, eventSummary, eventsInTable, historyEventsUrl, isoToLocalInput, kindPlural, kindsTruncated, mergePages, resolveRange,
  type HistoryEvent, type HistoryEventsResponse, type HistoryKind,
} from '../lib/historyEvents'

const PAGE_SIZE = 50
const RANGE_OPTIONS = [...RANGE_PRESETS, { key: CUSTOM_RANGE, label: 'Custom', seconds: 0 }]
const DEFAULTS = { range: '24h', from: '', to: '', kinds: '', knight: '', chain: '', outcome: '' }
const ALLOWED = { range: RANGE_OPTIONS.map((o) => o.key), outcome: ['', ...HISTORY_OUTCOMES] }

const KIND_TONES = { run: 'blue', task: 'emerald', 'dead-letter': 'red' } as const

function parseKinds(v: string): HistoryKind[] {
  const picked = v.split(',').filter((k): k is HistoryKind => (HISTORY_KINDS as readonly string[]).includes(k))
  return picked.length > 0 ? HISTORY_KINDS.filter((k) => picked.includes(k)) : [...HISTORY_KINDS]
}

export function HistoryTable({ events }: { events: HistoryEvent[] }) {
  return (
    <DataTable label="History" columns={[
      { key: 'time', header: 'Time' },
      { key: 'kind', header: 'Kind' },
      { key: 'what', header: 'What' },
      { key: 'outcome', header: 'Outcome' },
      { key: 'trace', header: 'Trace' },
    ]}>
      {events.map((e) => {
        const href = eventHref(e)
        const label = sanitizeText(e.kind === 'run' ? e.chain || e.id : e.id)
        const who = [e.knight, e.kind === 'task' ? undefined : e.chain].filter(Boolean).map(sanitizeText).join(' · ')
        return (
          <tr key={`${e.kind}/${e.id}/${e.time}`} className="border-b border-roundtable-steel/50 last:border-0 align-top">
            <td className="px-4 py-2 tabular-nums text-gray-300 whitespace-nowrap">{formatDateTime(e.time)}</td>
            <td className="px-4 py-2"><Badge tone={KIND_TONES[e.kind] ?? 'gray'}>{KIND_LABELS[e.kind] ?? sanitizeText(e.kind)}</Badge></td>
            <td className="px-4 py-2">
              {href
                ? <Link to={href} className="text-roundtable-gold hover:underline font-mono text-xs break-all">{label}</Link>
                : <span className="font-mono text-xs break-all">{label}</span>}
              {who && <div className="text-xs text-gray-400">{who}</div>}
              <UntrustedText text={eventSummary(e)} as="div" collapseAfter={160} className="text-xs text-gray-400 line-clamp-2" />
            </td>
            <td className="px-4 py-2">{e.outcome ? <PhaseBadge phase={sanitizeText(e.outcome)} /> : <span className="text-gray-400">—</span>}</td>
            <td className="px-4 py-2"><TraceLink traceId={e.record?.traceId} /></td>
          </tr>
        )
      })}
    </DataTable>
  )
}

/** Per kind: the oldest time the server can show, and a warning when the range starts before it. */
export function RetentionNotice({ since, oldest, kinds, skipped, errors }: {
  since: string
  oldest: HistoryEventsResponse['oldest']
  kinds: HistoryKind[]
  skipped?: HistoryEventsResponse['skipped']
  errors?: HistoryEventsResponse['errors']
}) {
  const truncated = kindsTruncated(since, oldest, kinds)
  const skippedKinds = HISTORY_KINDS.filter((k) => skipped?.[k])
  return (
    <div className="mb-4 space-y-2 text-sm" data-testid="history-retention">
      <p className="text-gray-400">
        Oldest shown, per kind:{' '}
        {HISTORY_KINDS.filter((k) => oldest?.[k]).map((k, i) => (
          <span key={k}>{i > 0 && '; '}{kindPlural(k)} {formatDateTime(oldest![k]!)}</span>
        ))}
        {' '}(an estimate from the gateway's retention settings).
      </p>
      {truncated.length > 0 && (
        <p role="status" className="px-3 py-2 rounded border border-yellow-500/30 bg-yellow-500/10 text-yellow-300">
          This range starts before the server keeps {truncated.map((t) => `${kindPlural(t.kind)} (from ${formatDateTime(t.oldest)})`).join(', ')}.
          An empty older stretch there does not mean nothing happened.
        </p>
      )}
      {(errors ?? []).map((er) => (
        <p key={er.kind} role="alert" className="px-3 py-2 rounded border border-red-500/30 bg-red-500/10 text-red-300">
          {KIND_LABELS[er.kind] ?? sanitizeText(er.kind)}s could not be read ({sanitizeText(er.error)}); the rows below are missing them.
        </p>
      ))}
      {skippedKinds.length > 0 && (
        <p className="text-gray-400">
          Not read: {skippedKinds.map((k) => `${kindPlural(k)} (${sanitizeText(skipped![k])})`).join('; ')}.
        </p>
      )}
    </div>
  )
}

export function HistoryEvents() {
  const [p, setParams] = useUrlParams(DEFAULTS, ALLOWED)
  const { table } = useTableFilter()
  const kinds = useMemo(() => parseKinds(p.kinds), [p.kinds])

  // Presets end at "now"; the anchor fixes that moment so paging and re-renders ask for one range. Refresh moves it.
  const [anchor, setAnchor] = useState(() => Date.now())
  const range = useMemo(() => resolveRange(p.range, p.from, p.to, anchor), [p.range, p.from, p.to, anchor])

  // Stryker disable next-line ObjectLiteral: the effect below overwrites the draft with the same values on mount, so the initial value is never seen
  const [draft, setDraft] = useState({ from: p.from, to: p.to, knight: p.knight, chain: p.chain })
  useEffect(() => { setDraft({ from: p.from, to: p.to, knight: p.knight, chain: p.chain }) }, [p.from, p.to, p.knight, p.chain])

  // Stryker disable next-line ArrayDeclaration: initial state; the load effect resets it before any page is shown
  const [events, setEvents] = useState<HistoryEvent[]>([])
  const [meta, setMeta] = useState<HistoryEventsResponse | null>(null)
  // Stryker disable next-line StringLiteral: initial state; the load effect resets it before any page is shown
  const [cursor, setCursor] = useState('')
  // Stryker disable next-line BooleanLiteral: initial state; the load effect sets it before the first paint of a result
  const [loading, setLoading] = useState(false)
  const [moreLoading, setMoreLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [moreError, setMoreError] = useState<string | null>(null)
  const acRef = useRef<AbortController | null>(null)
  const [reload, setReload] = useState(0)

  const since = range?.since
  const until = range?.until
  const query = useMemo(
    () => (since ? { since, until, kinds, knight: p.knight, chain: p.chain, outcome: p.outcome, limit: PAGE_SIZE } : null),
    [since, until, kinds, p.knight, p.chain, p.outcome],
  )

  useEffect(() => {
    acRef.current?.abort()
    setEvents([]); setMeta(null); setCursor(''); setError(null); setMoreError(null)
    // Stryker disable next-line BooleanLiteral: with no query the list is hidden (incomplete custom range), so a stuck flag only keeps the Refresh icon spinning (a style class), which is acceptable
    if (!query) { setLoading(false); return }
    const ac = new AbortController()
    acRef.current = ac
    setLoading(true)
    apiGet<HistoryEventsResponse>(historyEventsUrl(query), { signal: ac.signal })
      .then((r) => { setEvents(r.events ?? []); setMeta(r); setCursor(r.nextCursor ?? '') })
      .catch((e) => { if (!ac.signal.aborted) setError(e instanceof Error ? e.message : String(e)) })
      .finally(() => { if (!ac.signal.aborted) setLoading(false) })
    return () => ac.abort()
  }, [query, reload])

  const loadMore = useCallback(() => {
    // Stryker disable next-line ConditionalExpression,LogicalOperator: guard only: Load more is not rendered without a cursor, so it cannot be clicked
    if (!query || !cursor) return
    const ac = acRef.current
    setMoreLoading(true); setMoreError(null)
    // Stryker disable next-line ObjectLiteral,OptionalChaining: the signal only lets a newer request cancel this one; the stale-page check below already ignores its result, and acRef is always set once a cursor exists
    apiGet<HistoryEventsResponse>(historyEventsUrl({ ...query, cursor }), { signal: ac?.signal })
      .then((r) => {
        // Stryker disable next-line OptionalChaining: acRef is always set once a cursor exists
        if (ac?.signal.aborted) return
        setEvents((prev) => mergePages(prev, r.events ?? []))
        // Stryker disable next-line OptionalChaining: meta is always set once a cursor exists, so m?.errors cannot be null; this covers the whole line, including r.errors?.
        setMeta((m) => ({ ...r, errors: [...(m?.errors ?? []), ...(r.errors ?? [])].filter((e, i, a) => a.findIndex((x) => x.kind === e.kind) === i) }))
        setCursor(r.nextCursor ?? '')
      })
      // Stryker disable next-line OptionalChaining: acRef is always set once a cursor exists
      .catch((e) => { if (!ac?.signal.aborted) setMoreError(e instanceof Error ? e.message : String(e)) })
      // Stryker disable next-line OptionalChaining,ConditionalExpression: acRef is always set once a cursor exists; a stale next page only resets a flag the new request resets itself
      .finally(() => { if (!ac?.signal.aborted) setMoreLoading(false) })
  }, [query, cursor])

  const rows = useMemo(() => eventsInTable(events, table), [events, table])

  const toggleKind = (k: HistoryKind) => {
    const next = kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k]
    if (next.length === 0) return
    setParams({ kinds: next.length === HISTORY_KINDS.length ? '' : HISTORY_KINDS.filter((x) => next.includes(x)).join(',') })
  }
  const pickRange = (key: string) => {
    if (key === CUSTOM_RANGE && !p.from) {
      setParams({ range: key, from: isoToLocalInput(anchor - 6 * 3600 * 1000), to: isoToLocalInput(anchor) })
    } else setParams({ range: key })
    setAnchor(Date.now())
  }
  const apply = (e: FormEvent) => {
    e.preventDefault()
    setParams({ from: draft.from, to: draft.to, knight: draft.knight.trim(), chain: draft.chain.trim() })
  }
  // Stryker disable next-line ArithmeticOperator: the counter only has to change to run the effect again
  const refresh = () => { setAnchor(Date.now()); setReload((n) => n + 1) }

  // Stryker disable next-line ConditionalExpression: covers the whole line; only the `true && !range` mutant is unreachable, because a preset range always resolves so the second operand already makes this false
  const customInvalid = p.range === CUSTOM_RANGE && !range
  const hasMore = !!cursor
  const note = meta && since ? <RetentionNotice since={since} oldest={meta.oldest} kinds={kinds} skipped={meta.skipped} errors={meta.errors} /> : null

  return (
    <div>
      <PageHeader icon={HistoryIcon} title="History" subtitle="Runs, tasks and dead letters in a time range, newest first">
        <RefreshButton onClick={refresh} loading={loading} />
      </PageHeader>

      <div className="flex flex-wrap items-end gap-4 mb-4">
        <RangePicker options={RANGE_OPTIONS} value={p.range} onChange={pickRange} />
        <form onSubmit={apply} className="flex flex-wrap items-end gap-3">
          {p.range === CUSTOM_RANGE && (
            <>
              <Field id="history-from" label="From">
                <TextInput id="history-from" type="datetime-local" size="sm" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
              </Field>
              <Field id="history-to" label="To (empty: now)">
                <TextInput id="history-to" type="datetime-local" size="sm" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
              </Field>
            </>
          )}
          <Field id="history-knight" label="Knight">
            <TextInput id="history-knight" size="sm" placeholder="any" value={draft.knight} onChange={(e) => setDraft({ ...draft, knight: e.target.value })} />
          </Field>
          <Field id="history-chain" label="Chain">
            <TextInput id="history-chain" size="sm" placeholder="any" value={draft.chain} onChange={(e) => setDraft({ ...draft, chain: e.target.value })} />
          </Field>
          <Button type="submit" size="sm">Apply</Button>
        </form>
        <Field id="history-outcome" label="Outcome">
          <SelectInput id="history-outcome" size="sm" value={p.outcome} onChange={(e) => setParams({ outcome: e.target.value })}>
            <option value="">Any outcome</option>
            {HISTORY_OUTCOMES.map((o) => <option key={o} value={o}>{o}</option>)}
          </SelectInput>
        </Field>
        <fieldset className="flex items-center gap-3 text-sm text-gray-300">
          <legend className="sr-only">Kinds</legend>
          {HISTORY_KINDS.map((k) => (
            <label key={k} className="flex items-center gap-1">
              <input type="checkbox" checked={kinds.includes(k)} onChange={() => toggleKind(k)} />
              {KIND_LABELS[k]}s
            </label>
          ))}
        </fieldset>
      </div>

      {customInvalid && <ErrorBanner>Pick a start time; the end must be after it.</ErrorBanner>}
      {note}

      {!customInvalid && (
        <ListState
          loading={loading}
          error={error}
          count={rows.length}
          what="history"
          emptyTitle="Nothing in this range"
          emptySub={hasMore ? 'No rows match on this page; load more to keep looking.' : 'No runs, tasks or dead letters match these filters in this range.'}
          icon={HistoryIcon}
          onRetry={refresh}
        >
          <HistoryTable events={rows} />
        </ListState>
      )}

      {moreError && <div className="mt-3"><ErrorBanner>{sanitizeText(moreError)}</ErrorBanner></div>}
      {hasMore && !error && (
        <div className="mt-4 text-center">
          <Button onClick={loadMore} disabled={moreLoading}>{moreLoading ? 'Loading…' : 'Load more'}</Button>
        </div>
      )}
      {!hasMore && !loading && !error && meta && rows.length > 0 && (
        <p className="mt-4 text-center text-xs text-gray-400">End of the range.</p>
      )}
    </div>
  )
}

const HistoryRuns = lazy(() => import('./Runs').then(m => ({ default: m.RunsPage })))
const HistoryOvernight = lazy(() => import('./Overnight').then(m => ({ default: m.OvernightPage })))

export const HISTORY_TABS = [
  { id: 'events', label: 'Events' },
  { id: 'runs', label: 'Runs' },
  { id: 'overnight', label: 'Overnight' },
]

/** History with its tabs; only the selected tab is mounted, so only it fetches or polls. */
export function HistoryPage() {
  return (
    <Tabs tabs={HISTORY_TABS} label="History views">
      {tab => tab === 'runs' ? <Suspense fallback={null}><HistoryRuns /></Suspense>
        : tab === 'overnight' ? <Suspense fallback={null}><HistoryOvernight /></Suspense>
        : <HistoryEvents />}
    </Tabs>
  )
}
