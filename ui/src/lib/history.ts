/**
 * Types and pure helpers for metric history (#754, part of #752).
 *
 * Data comes from the history endpoints (#753):
 *   GET /api/history          index: configured, queries, limits
 *   GET /api/history/{query}  one range query: series of {t, v} points
 * The chart components take plain series (TrendSeries), so other endpoints can feed them.
 */

import type { UsageResponse, UsageRow } from './usage'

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
  /** Query start / end (unix seconds). The point at t totals the step that ENDS at t, so the first point is `from + step`. */
  start: number
  end: number
  step: number
  /** The axis the points are drawn on: the start of the first bucket to the end of the last. */
  from: number
  to: number
}

/** Local midnight (browser time zone) `daysBack` calendar days before the day of `nowMs` (negative: after), in unix seconds. */
export function localMidnight(nowMs: number, daysBack = 0): number {
  const d = new Date(nowMs)
  return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate() - daysBack).getTime() / 1000)
}

/**
 * The query window for a range. Every server point at t totals the step that ends at t (increase over
 * [step]), so the window is built from buckets: the first bucket starts at `from` and the last ends at
 * `to`, the next step boundary after now (the server accepts an end in the future, so the current partial
 * step is included). The query then runs from `from + step` to `to`.
 *
 * Ranges of a day or less step by 15 minutes. Longer ranges start at local midnight (browser time zone)
 * and step by an hour (up to 7 days; a day when `daily`) or a day, so each day is a whole number of steps (#645). `to` is the end of
 * the step bucket that contains now (buckets are fixed-length, so after a DST change they drift off local midnight). The step is raised if the limits would otherwise be exceeded, and the
 * start is clamped to the server's maximum range (a DST change can make 90 calendar days longer than 90 * 24h).
 */
export function historyWindow(range: RangeOption, nowMs: number, limits?: HistoryLimits | null, daily = false): HistoryWindow {
  let step = range.seconds <= DAY ? 900 : !daily && range.seconds <= 7 * DAY ? 3600 : DAY
  if (limits) step = Math.min(Math.max(step, limits.minStepSeconds), limits.maxStepSeconds)
  const nowSec = Math.floor(nowMs / 1000)
  const days = Math.round(range.seconds / DAY)
  for (;;) {
    let from: number
    let to: number
    if (range.seconds <= DAY) {
      to = (Math.floor(nowSec / step) + 1) * step
      from = to - range.seconds
    } else {
      from = localMidnight(nowMs, days - 1)
      to = from + (Math.floor((nowSec - from) / step) + 1) * step
    }
    let start = from + step
  // Stryker disable next-line EqualityOperator: at to - start == maxRangeSeconds the clamp sets start to the same value, so > and >= behave alike
    if (limits && to - start > limits.maxRangeSeconds) {
      start = to - limits.maxRangeSeconds
      from = start - step
    }
    if (limits && Math.floor((to - start) / step) + 1 > limits.maxPoints && step < limits.maxStepSeconds) {
      step *= 2
      continue
    }
    return { start, end: to, step, from, to }
  }
}

/** Optional label filters; trigger and chain are exact names. */
export interface HistoryOpts {
  table?: string
  knight?: string
  trigger?: string
  chain?: string
}

export function historyUrl(query: string, w: Pick<HistoryWindow, 'start' | 'end' | 'step'>, opts: HistoryOpts = {}): string {
  const p = new URLSearchParams({ start: String(w.start), end: String(w.end), step: String(w.step) })
  if (opts.table && opts.table !== 'none') p.set('table', opts.table)
  if (opts.knight) p.set('knight', opts.knight)
  if (opts.trigger) p.set('trigger', opts.trigger)
  if (opts.chain) p.set('chain', opts.chain)
  return `/api/history/${encodeURIComponent(query)}?${p}`
}

/** Whether the index lists a query as usable. A query the server could not check (available null) is kept. */
export function queryListed(index: HistoryIndex | null | undefined, name: string): boolean {
  if (!index?.configured) return false
  const q = index.queries?.find((e) => e.name === name)
  return !!q && q.available !== false
}

// Stryker disable next-line ObjectLiteral: the fallback label is the same p50 / p95 for these two quantiles, so an empty map changes nothing
const QUANTILE_LABELS: Record<string, string> = { '0.5': 'p50', '0.95': 'p95' }

/**
 * Turns a history response into series, one per quantile (p50, p95), sorted by quantile. A server point at t
 * covers the step before t, so each point is moved to the start of its bucket (t - step).
 */
export function quantileSeries(resp: HistoryResponse | null | undefined): TrendSeries[] {
  if (!resp?.series) return []
  return resp.series
    .filter((s) => s.points?.length > 0)
    .map((s) => {
      const q = s.labels?.quantile ?? ''
      const points = s.points.map((p) => ({ t: p.t - (resp.step || 0), v: p.v }))
      return { key: q || 'value', label: QUANTILE_LABELS[q] ?? (q ? `p${Math.round(Number(q) * 100)}` : 'value'), points }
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

/**
 * One series per value of a label (an outcome, a reason, a knight), sorted by label. Each point is moved to the
 * start of its bucket. A value of the label that is empty is shown as "none".
 */
export function labelSeries(resp: HistoryResponse | null | undefined, label: string): TrendSeries[] {
  if (!resp?.series) return []
  const by = new Map<string, HistoryPoint[]>()
  for (const s of resp.series) {
    if (!s.points?.length) continue
    const key = s.labels?.[label] || 'none'
    const pts = s.points.map((p) => ({ t: p.t - (resp.step || 0), v: p.v }))
    by.set(key, [...(by.get(key) ?? []), ...pts])
  }
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, points]) => ({ key, label: key, points: points.sort((a, b) => a.t - b.t) }))
}

/** One series per step for one quantile ("0.5" or "0.95") of a per-step history response (chain-step-duration). */
export function stepQuantileSeries(resp: HistoryResponse | null | undefined, quantile: string): TrendSeries[] {
  if (!resp?.series) return []
  return resp.series
    .filter((s) => s.labels?.quantile === quantile && s.points?.length > 0)
    .map((s) => {
      const key = s.labels.step || 'none'
      return { key, label: key, points: s.points.map((p) => ({ t: p.t - (resp.step || 0), v: p.v })) }
    })
    .sort((a, b) => a.key.localeCompare(b.key))
}

/**
 * Success rate (0..1) per bucket for each chain in a chain-runs response (series labelled chain, status).
 * Only "succeeded" counts as a success; the denominator is every outcome reported. The operator records a
 * no-op run as "succeeded" in chain-runs and also in chain-noop-runs, so when noop (series labelled chain)
 * is given its count is subtracted from both the succeeded count and the total. A bucket with no
 * remaining runs has no point.
 */
export function chainSuccessRates(resp: HistoryResponse | null | undefined, noop?: HistoryResponse | null): Map<string, HistoryPoint[]> {
  const out = new Map<string, HistoryPoint[]>()
  if (!resp?.series) return out
  const sums = new Map<string, Map<number, { ok: number; all: number }>>()
  for (const s of resp.series) {
    const chain = s.labels?.chain
    if (!chain) continue
    const byT = sums.get(chain) ?? new Map<number, { ok: number; all: number }>()
    sums.set(chain, byT)
    // Stryker disable next-line ArrayDeclaration: a fake point gives a NaN bucket that the all > 0 filter drops
    for (const p of s.points ?? []) {
      const t = p.t - (resp.step || 0)
      const cur = byT.get(t) ?? { ok: 0, all: 0 }
      cur.all += p.v
      if (s.labels.status === 'succeeded') cur.ok += p.v
      byT.set(t, cur)
    }
  }
  // Stryker disable next-line ArrayDeclaration: a fake series has no chain label, so it is skipped
  for (const s of noop?.series ?? []) {
    const byT = s.labels?.chain ? sums.get(s.labels.chain) : undefined
    if (!byT) continue
    // Stryker disable next-line ArrayDeclaration: a fake point has no bucket in the map, so it is skipped
    for (const p of s.points ?? []) {
      // Stryker disable next-line OptionalChaining: noop is never null inside its loop
      const cur = byT.get(p.t - (noop?.step || 0))
      if (!cur) continue
      cur.all = Math.max(0, cur.all - p.v)
      cur.ok = Math.max(0, cur.ok - p.v)
    }
  }
  for (const [chain, byT] of sums) {
    const pts = [...byT.entries()]
      .filter(([, v]) => v.all > 0)
      .map(([t, v]) => ({ t, v: v.ok / v.all }))
      .sort((a, b) => a.t - b.t)
    if (pts.length > 0) out.set(chain, pts)
  }
  return out
}

/** The longest range GET /api/usage accepts, in seconds. */
export const USAGE_MAX_RANGE = 30 * DAY

/** GET /api/usage for one chain by day over a history window (at most the last 30 days of it). */
export function chainUsageUrl(w: Pick<HistoryWindow, 'from' | 'to'>, chain: string, table?: string, tz?: string): string {
  const start = Math.max(w.from, w.to - USAGE_MAX_RANGE)
  const p = new URLSearchParams({
    start: new Date(start * 1000).toISOString().replace('.000Z', 'Z'),
    end: new Date(w.to * 1000).toISOString().replace('.000Z', 'Z'),
    bucket: 'day',
    groupBy: 'chain',
    chain,
  })
  if (table && table !== 'none') p.set('table', table)
  if (tz) p.set('tz', tz)
  return `/api/usage?${p}`
}

/** Cost per day and cost per run from usage rows of one chain. Cost per run skips days without runs. */
export function chainCostSeries(resp: UsageResponse | null | undefined, chain: string): { cost: TrendSeries[]; perRun: TrendSeries[] } {
  // Stryker disable next-line ArrayDeclaration: a fake row has no group, so the chain filter drops it
  const rows = (resp?.rows ?? []).filter((r) => r.group?.chain === chain && Number.isFinite(Date.parse(r.bucket)))
  const t = (r: UsageRow) => Math.floor(Date.parse(r.bucket) / 1000)
  const cost = rows.filter((r) => Number.isFinite(r.costUSD)).map((r) => ({ t: t(r), v: r.costUSD as number }))
  const perRun = rows.filter((r) => Number.isFinite(r.costUSD) && (r.runs ?? 0) > 0).map((r) => ({ t: t(r), v: (r.costUSD as number) / (r.runs as number) }))
  const mk = (key: string, label: string, pts: HistoryPoint[]): TrendSeries[] => (pts.length ? [{ key, label, points: pts.sort((a, b) => a.t - b.t) }] : [])
  return { cost: mk('cost', 'cost', cost), perRun: mk('perRun', 'per run', perRun) }
}
