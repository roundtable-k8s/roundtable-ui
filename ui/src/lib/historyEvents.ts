/**
 * Merged history of runs, tasks and dead letters (#757, part of #752).
 *
 * Data comes from GET /api/history/events (#761): one newest-first page of rows from the
 * gateway's three lists, a cursor for the next page, and per kind the oldest time the server
 * is expected to be able to show (an estimate from the gateway's retention settings).
 */

export type HistoryKind = 'run' | 'task' | 'dead-letter'
export const HISTORY_KINDS: readonly HistoryKind[] = ['run', 'task', 'dead-letter']
export const HISTORY_OUTCOMES = ['succeeded', 'failed', 'running', 'pending'] as const

export const KIND_LABELS: Record<HistoryKind, string> = { run: 'Run', task: 'Task', 'dead-letter': 'Dead letter' }
const KIND_PLURALS: Record<HistoryKind, string> = { run: 'runs', task: 'tasks', 'dead-letter': 'dead letters' }

export interface HistoryEvent {
  kind: HistoryKind
  id: string
  time: string
  outcome?: string
  knight?: string
  chain?: string
  /** The gateway's own record; row text from it is untrusted. */
  record?: HistoryRecord
}

export interface HistoryRecord {
  table?: string
  traceId?: string
  task?: string | { task?: string }
  error?: string
  reason?: string
  run?: string
  namespace?: string
}

export interface HistoryEventsResponse {
  events: HistoryEvent[]
  nextCursor?: string
  oldest?: Partial<Record<HistoryKind, string>>
  errors?: { kind: HistoryKind; error: string }[]
  skipped?: Partial<Record<HistoryKind, string>>
  since?: string
  until?: string
}

export interface HistoryQuery {
  since: string
  until?: string
  kinds: HistoryKind[]
  knight?: string
  chain?: string
  outcome?: string
  cursor?: string
  limit?: number
}

export function historyEventsUrl(q: HistoryQuery): string {
  const p = new URLSearchParams({ since: q.since })
  if (q.until) p.set('until', q.until)
  // All three kinds is the server's default; send the list only when it narrows.
  if (q.kinds.length > 0 && q.kinds.length < HISTORY_KINDS.length) p.set('kinds', q.kinds.join(','))
  if (q.knight) p.set('knight', q.knight)
  if (q.chain) p.set('chain', q.chain)
  if (q.outcome) p.set('outcome', q.outcome)
  if (q.limit) p.set('limit', String(q.limit))
  if (q.cursor) p.set('cursor', q.cursor)
  return `/api/history/events?${p}`
}

export interface RangePreset { key: string; label: string; seconds: number }

export const RANGE_PRESETS: RangePreset[] = [
  { key: '1h', label: '1 hour', seconds: 3600 },
  { key: '6h', label: '6 hours', seconds: 6 * 3600 },
  { key: '24h', label: '24 hours', seconds: 86400 },
  { key: '7d', label: '7 days', seconds: 7 * 86400 },
  { key: '30d', label: '30 days', seconds: 30 * 86400 },
]
export const CUSTOM_RANGE = 'custom'

/** A `datetime-local` value (browser time zone) as an ISO time; null when empty or invalid. */
export function localInputToIso(v: string): string | null {
  // Stryker disable next-line ConditionalExpression: an empty string is already rejected below, since new Date('') is an invalid date
  if (!v) return null
  const t = new Date(v)
  return Number.isNaN(t.getTime()) ? null : t.toISOString()
}

/** An ISO time as a `datetime-local` value (browser time zone, minutes). */
export function isoToLocalInput(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export interface ResolvedRange { since: string; until?: string }

/** The query range for a preset (ending now) or a custom from/to; null while a custom range is incomplete or backwards. */
export function resolveRange(range: string, from: string, to: string, nowMs: number): ResolvedRange | null {
  if (range === CUSTOM_RANGE) {
    const since = localInputToIso(from)
    if (!since) return null
    const until = localInputToIso(to) ?? undefined
    if (until && Date.parse(until) <= Date.parse(since)) return null
    return { since, until }
  }
  const preset = RANGE_PRESETS.find((p) => p.key === range) ?? RANGE_PRESETS[2]
  return { since: new Date(nowMs - preset.seconds * 1000).toISOString() }
}

/**
 * Kinds whose estimated oldest time is later than the start of the range: the range reaches
 * further back than the server keeps that list, so an empty older stretch does not mean
 * nothing happened.
 */
export function kindsTruncated(since: string, oldest: HistoryEventsResponse['oldest'], kinds: HistoryKind[]): { kind: HistoryKind; oldest: string }[] {
  const s = Date.parse(since)
  const out: { kind: HistoryKind; oldest: string }[] = []
  for (const kind of HISTORY_KINDS) {
    const o = oldest?.[kind]
    if (!kinds.includes(kind) || !o) continue
    if (Number.isFinite(s) && Date.parse(o) > s) out.push({ kind, oldest: o })
  }
  return out
}

export function kindPlural(kind: HistoryKind): string { return KIND_PLURALS[kind] }

/** Where a row's existing detail view lives. */
export function eventHref(e: HistoryEvent): string | null {
  switch (e.kind) {
    case 'run':
      return e.chain ? `/chains?chain=${encodeURIComponent(e.chain)}` : null
    case 'task':
      return e.id ? `/live?task=${encodeURIComponent(e.id)}` : null
    case 'dead-letter':
      return '/failed'
  }
}

/** Short text of what the row was about, from the record; untrusted, render with UntrustedText. */
export function eventSummary(e: HistoryEvent): string {
  const r = e.record
  if (!r) return ''
  if (e.kind === 'dead-letter') return r.error || r.reason || ''
  const t = r.task
  if (typeof t === 'string') return t
  return t?.task ?? ''
}

/** Rows narrowed to a table ('' = all). Runs carry no table and stay visible. */
export function eventsInTable(events: HistoryEvent[], table: string): HistoryEvent[] {
  if (!table) return events
  return events.filter((e) => e.kind === 'run' || (e.record?.table || 'none') === table)
}

/** Appends a page, dropping rows already shown (a refresh can overlap). */
export function mergePages(prev: HistoryEvent[], next: HistoryEvent[]): HistoryEvent[] {
  const seen = new Set(prev.map((e) => `${e.kind}/${e.id}/${e.time}`))
  return [...prev, ...next.filter((e) => !seen.has(`${e.kind}/${e.id}/${e.time}`))]
}
