/**
 * Types and pure helpers for the table's usage records (#765, part of #752).
 * Data comes from GET /api/usage (the gateway's usage summary: tasks and chain steps, each counted once).
 * Days are calendar days in the browser's time zone, which is sent as `tz`.
 */
import { localMidnight, type RangeOption, type TrendSeries } from './history'

export interface UsageTokens {
  input?: number
  output?: number
  cacheRead?: number
  cacheWrite?: number
}

export interface UsageRow {
  /** Start of the bucket (RFC 3339, in tz). */
  bucket: string
  /** The value of each groupBy dimension. */
  group?: Record<string, string>
  tasks?: number
  costUSD?: number
  tokens?: UsageTokens
  durationMs?: number
  turns?: number
  toolCalls?: number
  /** Chain runs; present when grouped by chain. */
  runs?: number
}

export interface UsageResponse {
  /** The oldest record held; null/absent when there are none. Days before it are "no data", not zero. */
  oldestRecordAt?: string | null
  rows?: UsageRow[] | null
}

export type UsageGroup = 'knight' | 'model' | 'kind' | 'status'

const DAY = 86400

/** 7, 14 or 28 days: the API refuses more than 30, and a DST change can add an hour. */
export const USAGE_RANGES: RangeOption[] = [7, 14, 28].map((d) => ({ key: `${d}d`, label: `${d} days`, seconds: d * DAY }))

export interface UsageWindow {
  /** Start of each local calendar day, unix seconds, oldest first. */
  days: number[]
  /** End of the last day (the next local midnight). */
  end: number
}

export function usageWindow(days: number, nowMs: number): UsageWindow {
  const starts = Array.from({ length: days }, (_, i) => localMidnight(nowMs, days - 1 - i))
  return { days: starts, end: localMidnight(nowMs, -1) }
}

export interface UsageOpts {
  table?: string
  knight?: string
  groupBy?: UsageGroup[]
}

export function usageUrl(w: UsageWindow, opts: UsageOpts = {}): string {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  const p = new URLSearchParams({
    start: new Date(w.days[0] * 1000).toISOString().replace('.000Z', 'Z'),
    end: new Date(w.end * 1000).toISOString().replace('.000Z', 'Z'),
    bucket: 'day',
  })
  if (tz) p.set('tz', tz)
  if (opts.table && opts.table !== 'none') p.set('table', opts.table)
  if (opts.knight) p.set('knight', opts.knight)
  if (opts.groupBy?.length) p.set('groupBy', opts.groupBy.join(','))
  return `/api/usage?${p}`
}

/** Whether a day has data: false for days that end before the oldest record the server reports (or when it has none). */
export function dayHasData(w: UsageWindow, i: number, oldestRecordAt: string | null | undefined): boolean {
  const oldest = oldestRecordAt ? Date.parse(oldestRecordAt) / 1000 : NaN
  // Stryker disable next-line ConditionalExpression: with no valid oldest record, the comparison below is false anyway (NaN)
  if (!Number.isFinite(oldest)) return false
  const end = i + 1 < w.days.length ? w.days[i + 1] : w.end
  return end > oldest
}

/** The index of the day a row falls on: the last day starting at or before its bucket. -1 when outside the window. */
function dayIndex(w: UsageWindow, bucket: string): number {
  const t = Date.parse(bucket) / 1000
  if (!Number.isFinite(t) || t >= w.end) return -1
  let found = -1
  // Stryker disable next-line EqualityOperator: past the last day, w.days[i] is undefined and the comparison is false
  for (let i = 0; i < w.days.length; i++) if (w.days[i] <= t) found = i
  return found
}

/**
 * One series per value of `key` (a group value, or a fixed key), one point per day that has data. A day with data
 * and no rows is a zero; a day before the oldest record has no point (a gap), never a zero.
 */
export function usageSeries(
  resp: UsageResponse | null | undefined,
  w: UsageWindow,
  pick: (r: UsageRow) => number,
  keyOf: (r: UsageRow) => string,
): TrendSeries[] {
  if (!resp) return []
  const sums = new Map<string, number[]>()
  // Stryker disable next-line ArrayDeclaration: a missing rows list is skipped; a placeholder string has no bucket, so dayIndex returns -1 and it is skipped too
  for (const r of resp.rows ?? []) {
    const i = dayIndex(w, r.bucket)
    if (i < 0) continue
    const k = keyOf(r)
    const arr = sums.get(k) ?? new Array<number>(w.days.length).fill(0)
    arr[i] += pick(r) || 0
    sums.set(k, arr)
  }
  // Stryker disable next-line MethodExpression: the sort below orders the entries, so only the set of entries matters
  return [...sums.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, arr]) => ({
      key,
      label: key,
      points: arr.flatMap((v, i) => (dayHasData(w, i, resp.oldestRecordAt) ? [{ t: w.days[i], v }] : [])),
    }))
}

export const cost = (r: UsageRow) => r.costUSD ?? 0
export const group = (name: UsageGroup) => (r: UsageRow) => r.group?.[name] || 'none'
export const TOKEN_TYPES = ['input', 'output', 'cacheRead', 'cacheWrite'] as const
export const TOKEN_LABELS: Record<(typeof TOKEN_TYPES)[number], string> = { input: 'Input', output: 'Output', cacheRead: 'Cache read', cacheWrite: 'Cache write' }

/** Per-day totals of one kind, across every group (the "Total" line). */
export function totalSeries(resp: UsageResponse | null | undefined, w: UsageWindow, pick: (r: UsageRow) => number, label = 'Total'): TrendSeries[] {
  const s = usageSeries(resp, w, pick, () => label)
  return s
}

/** One series per token type, summed over the rows given. */
export function tokenSeries(resp: UsageResponse | null | undefined, w: UsageWindow, knight?: string): TrendSeries[] {
  if (!resp) return []
  // Stryker disable next-line ArrayDeclaration: a placeholder string never has a group, so the filter drops it, as it drops the empty list
  const rows = knight ? (resp.rows ?? []).filter((r) => r.group?.knight === knight) : resp.rows
  const sub = { ...resp, rows }
  return TOKEN_TYPES.map((t) => usageSeries(sub, w, (r) => r.tokens?.[t] ?? 0, () => TOKEN_LABELS[t])[0] ?? { key: TOKEN_LABELS[t], label: TOKEN_LABELS[t], points: allZero(resp, w) })
}

function allZero(resp: UsageResponse, w: UsageWindow) {
  return w.days.flatMap((t, i) => (dayHasData(w, i, resp.oldestRecordAt) ? [{ t, v: 0 }] : []))
}

/** Sum of a series' points; the week's total equals the sum of its days by construction. */
export const sumSeries = (s: TrendSeries[]) => s.reduce((a, x) => a + x.points.reduce((b, p) => b + p.v, 0), 0)

/** Whether a task status counts as a success. */
export function isSuccess(status: string): boolean {
  return /^(succeeded|success|completed|complete|ok|done)$/i.test(status)
}

/** Success rate (0..1) per day for the rows (grouped by status); null where the day has no data or no finished task. */
export function successRates(resp: UsageResponse | null | undefined, w: UsageWindow, knight?: string): (number | null)[] {
  const ok = new Array<number>(w.days.length).fill(0)
  const all = new Array<number>(w.days.length).fill(0)
  // Stryker disable next-line ArrayDeclaration: a placeholder string has no bucket, so dayIndex returns -1 and it is skipped
  for (const r of resp?.rows ?? []) {
    if (knight && r.group?.knight !== knight) continue
    const i = dayIndex(w, r.bucket)
    // Stryker disable next-line ConditionalExpression: a row outside the window writes to a non-index property (-1) that map never reads
    if (i < 0) continue
    const n = r.tasks ?? 0
    all[i] += n
    // Stryker disable next-line StringLiteral: an empty status is not a success either way, and the placeholder is not one either
    if (isSuccess(r.group?.status ?? '')) ok[i] += n
  }
  // Stryker disable next-line OptionalChaining: n > 0 needs a response, so resp is never null when oldestRecordAt is read
  return all.map((n, i) => (n > 0 && dayHasData(w, i, resp?.oldestRecordAt) ? ok[i] / n : null))
}
