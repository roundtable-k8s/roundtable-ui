/**
 * Types and pure helpers for metric history (#754, part of #752).
 *
 * Data comes from the history endpoints (#753):
 *   GET /api/history          index: configured, queries, limits
 *   GET /api/history/{query}  one range query: series of {t, v} points
 * The chart components take plain series (TrendSeries), so other endpoints can feed them.
 */

export interface HistoryIndexEntry {
  name: string
  description: string
  unit: string
  /** null when the server could not say. */
  available: boolean | null
}

export interface HistoryLimits {
  maxRangeSeconds: number
  minStepSeconds: number
  maxStepSeconds: number
  maxPoints: number
}

export interface HistoryIndex {
  configured: boolean
  queries: HistoryIndexEntry[]
  limits: HistoryLimits
}

export interface HistoryPoint {
  /** unix seconds */
  t: number
  v: number
}

export interface HistorySeries {
  labels: Record<string, string>
  points: HistoryPoint[]
}

export interface HistoryResponse {
  query: string
  unit: string
  start: number
  end: number
  step: number
  series: HistorySeries[]
}

/** A series ready to draw: a label and its points (a missing step is simply absent). */
export interface TrendSeries {
  key: string
  label: string
  points: HistoryPoint[]
}

export interface RangeOption {
  key: string
  label: string
  seconds: number
}

const DAY = 86400

/** 24 hours, 7 days, and the longest range the server reports (when longer than 7 days). */
export function rangeOptions(limits?: Pick<HistoryLimits, 'maxRangeSeconds'> | null): RangeOption[] {
  const opts: RangeOption[] = [
    { key: '24h', label: '24 hours', seconds: DAY },
    { key: '7d', label: '7 days', seconds: 7 * DAY },
  ]
  const max = limits?.maxRangeSeconds ?? 0
  const days = Math.floor(max / DAY)
  if (days > 7) opts.push({ key: `${days}d`, label: `${days} days`, seconds: days * DAY })
  return opts
}

export interface HistoryWindow {
  start: number
  end: number
  step: number
}

/** Local midnight (browser time zone) `daysBack` calendar days before the day of `nowMs`, in unix seconds. */
export function localMidnight(nowMs: number, daysBack = 0): number {
  const d = new Date(nowMs)
  return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate() - daysBack).getTime() / 1000)
}

/**
 * The query window for a range. Ranges of a day or less step by 15 minutes. Longer ranges start at
 * local midnight, so the first point is the start of a calendar day in the browser's time zone, and step
 * by an hour (up to 7 days) or a day, so each day is a whole number of steps (#645). `end` is `now`
 * floored to the step so the URL, and so the cached request, stays stable within a step.
 * The step is raised if the limits would otherwise be exceeded.
 */
export function historyWindow(range: RangeOption, nowMs: number, limits?: HistoryLimits | null): HistoryWindow {
  let step = range.seconds <= DAY ? 900 : range.seconds <= 7 * DAY ? 3600 : DAY
  if (limits) step = Math.min(Math.max(step, limits.minStepSeconds), limits.maxStepSeconds)
  const nowSec = Math.floor(nowMs / 1000)
  const end = nowSec - (nowSec % 60)
  let start: number
  if (range.seconds <= DAY) {
    start = end - range.seconds
    start -= start % step
  } else {
    start = localMidnight(nowMs, Math.round(range.seconds / DAY) - 1)
  }
  if (limits) {
    // Stay inside maxPoints.
    while (Math.floor((end - start) / step) + 1 > limits.maxPoints && step < limits.maxStepSeconds) step *= 2
  }
  return { start, end, step }
}

export function historyUrl(query: string, w: HistoryWindow, opts: { table?: string; knight?: string } = {}): string {
  const p = new URLSearchParams({ start: String(w.start), end: String(w.end), step: String(w.step) })
  if (opts.table && opts.table !== 'none') p.set('table', opts.table)
  if (opts.knight) p.set('knight', opts.knight)
  return `/api/history/${encodeURIComponent(query)}?${p}`
}

/** Whether the index lists a query as usable. A query the server could not check (available null) is kept. */
export function queryListed(index: HistoryIndex | null | undefined, name: string): boolean {
  if (!index?.configured) return false
  const q = index.queries?.find((e) => e.name === name)
  return !!q && q.available !== false
}

const QUANTILE_LABELS: Record<string, string> = { '0.5': 'p50', '0.95': 'p95' }

/** Turns a history response into series, one per quantile (p50, p95), sorted by quantile. */
export function quantileSeries(resp: HistoryResponse | null | undefined): TrendSeries[] {
  if (!resp?.series) return []
  return resp.series
    .filter((s) => s.points?.length > 0)
    .map((s) => {
      const q = s.labels?.quantile ?? ''
      return { key: q || 'value', label: QUANTILE_LABELS[q] ?? (q ? `p${Math.round(Number(q) * 100)}` : 'value'), points: s.points }
    })
    .sort((a, b) => a.key.localeCompare(b.key))
}

/** Splits points into runs; a break wherever the gap between points is more than 1.5 steps. Never fills with zeros. */
export function segments(points: HistoryPoint[], step: number): HistoryPoint[][] {
  const sorted = [...points].filter((p) => Number.isFinite(p.v) && Number.isFinite(p.t)).sort((a, b) => a.t - b.t)
  const out: HistoryPoint[][] = []
  for (const p of sorted) {
    const cur = out[out.length - 1]
    if (cur && p.t - cur[cur.length - 1].t <= step * 1.5) cur.push(p)
    else out.push([p])
  }
  return out
}
