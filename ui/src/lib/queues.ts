/**
 * Types and pure helpers for the Queues page (#185 / #206).
 *
 * Data comes from two API endpoints:
 *   GET /api/queues          live JetStream consumer info per knight (#204)
 *   GET /api/queues/history  15 s samples (6 h ring buffer) + scale events (#205)
 */
import { formatSecondsLadder } from './format'
import {
  queryListed,
  rangeOptions,
  type HistoryIndex,
  type HistoryLimits,
  type HistoryResponse,
  type HistoryWindow,
  type RangeOption,
} from './history'

export interface SequencePair {
  consumerSeq: number
  streamSeq: number
  lastActive?: string
}

/** One knight's live queue, from GET /api/queues. */
export interface KnightQueue {
  /** RoundTable the object belongs to; "none" when unset. List endpoints accept ?table=<name>. */
  table?: string
  knight: string
  stream: string
  consumer: string
  consumerFound: boolean
  pending: number
  ackPending: number
  redelivered: number
  waiting: number
  delivered: SequencePair
  ackFloor: SequencePair
  oldestPendingAt?: string
  oldestWaitSeconds: number
  concurrency: number
  replicas: number
  readyReplicas: number
  freeSlots: number
  error?: string
}

/** One 15 s sample. Queue fields are null when the consumer could not be read. */
export interface QueueSample {
  t: string
  pending: number | null
  ackPending: number | null
  redelivered: number | null
  waiting: number | null
  replicas: number
  readyReplicas: number
  desiredReplicas?: number
  maxReplicas?: number
}

export interface ScaleEvent {
  t: string
  direction: 'up' | 'down' | string
  from?: number
  to: number
  reason: string
  k8sReason?: string
  source: 'hpa' | 'keda' | 'sample' | string
  object?: string
}

/** One knight's history, from GET /api/queues/history. */
export interface KnightQueueHistory {
  knight: string
  intervalSeconds: number
  retentionSeconds: number
  samples: QueueSample[]
  events: ScaleEvent[]
  grafanaUrl?: string
}

/** Oldest wait above this raises a warning badge. */
export const OLDEST_WAIT_WARN_SECONDS = 5 * 60

/** Compact wait duration: 45s, 3m 20s, 1h 5m; zero or less is "—". */
export function formatWait(seconds: number | null | undefined): string {
  // Stryker disable next-line ConditionalExpression,LogicalOperator: null, NaN and Infinity all end as '—' through formatSecondsLadder, so the guard only short-circuits
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return '—'
  return formatSecondsLadder(Math.floor(seconds))
}

/** The most recent known max replica count from a knight's history. */
export function latestMaxReplicas(history?: KnightQueueHistory): number | undefined {
  if (!history) return undefined
  for (let i = history.samples.length - 1; i >= 0; i--) {
    const m = history.samples[i].maxReplicas
    if (m != null) return m
  }
  return undefined
}

export type QueueWarningKind = 'oldest-wait' | 'saturated'

export interface QueueWarning {
  kind: QueueWarningKind
  label: string
  detail: string
}

/**
 * Warnings for one knight:
 *  - oldest-wait: the oldest pending task has waited longer than the threshold.
 *  - saturated:   tasks are pending, there are no free slots and replicas are
 *                 at max, so KEDA cannot help.
 */
export function queueWarnings(
  q: KnightQueue,
  maxReplicas: number | undefined,
  thresholdSeconds = OLDEST_WAIT_WARN_SECONDS,
): QueueWarning[] {
  const out: QueueWarning[] = []
  if (!q.consumerFound || q.error) return out
  if (q.oldestWaitSeconds > thresholdSeconds) {
    out.push({
      kind: 'oldest-wait',
      label: `Waiting ${formatWait(q.oldestWaitSeconds)}`,
      detail: `Oldest task has waited longer than ${formatWait(thresholdSeconds)}`,
    })
  }
  if (
    q.pending > 0 &&
    q.freeSlots <= 0 &&
    // Stryker disable next-line ConditionalExpression: with maxReplicas undefined, `q.replicas >= maxReplicas` is already false
    maxReplicas != null &&
    q.replicas >= maxReplicas
  ) {
    out.push({
      kind: 'saturated',
      label: 'At max replicas',
      detail: `${q.pending} pending, no free slots and ${q.replicas}/${maxReplicas} replicas`,
    })
  }
  return out
}

/** Only allow http(s) links from the API into an href. */
export function safeExternalUrl(url: string | undefined): string | undefined {
  // Stryker disable next-line ConditionalExpression: an empty url makes new URL() throw, which also returns undefined
  if (!url) return undefined
  try {
    const u = new URL(url)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : undefined
  // Stryker disable next-line BlockStatement: an empty catch also returns undefined
  } catch {
    return undefined
  }
}

/** Point on a sparkline in SVG coordinates; y is null for gaps. */
export interface SparkPoint {
  x: number
  y: number | null
}

export interface SparkGeometry {
  pending: SparkPoint[]
  replicas: SparkPoint[]
  events: { x: number; event: ScaleEvent }[]
  pendingMax: number
  replicasMax: number
  t0: number
  t1: number
}

/**
 * Lay samples out on [0,width] × [0,height] (y down) for two small charts that
 * share one time axis: pending tasks and replicas. Each has its own y-scale
 * from 0 to its max; they are drawn as separate charts, never on a dual axis.
 */
export function sparkGeometry(
  samples: QueueSample[],
  events: ScaleEvent[],
  width: number,
  height: number,
): SparkGeometry {
  const times = samples.map(s => Date.parse(s.t))
  const t0 = times.length ? Math.min(...times) : 0
  const t1 = times.length ? Math.max(...times) : 0
  const span = t1 - t0
  const xOf = (t: number) => (span > 0 ? ((t - t0) / span) * width : width)

  const pendingMax = Math.max(1, ...samples.map(s => s.pending ?? 0))
  const replicasMax = Math.max(
    1,
    ...samples.map(s => Math.max(s.replicas, s.maxReplicas ?? 0)),
  )
  const yOf = (v: number, max: number) => height - (v / max) * height

  return {
    pending: samples.map((s, i) => ({
      x: xOf(times[i]),
      y: s.pending == null ? null : yOf(s.pending, pendingMax),
    })),
    replicas: samples.map((s, i) => ({ x: xOf(times[i]), y: yOf(s.replicas, replicasMax) })),
    events: events
      .map(e => ({ t: Date.parse(e.t), event: e }))
      .filter(e => Number.isFinite(e.t) && e.t >= t0 && e.t <= t1)
      .map(e => ({ x: xOf(e.t), event: e.event })),
    pendingMax,
    replicasMax,
    t0,
    t1,
  }
}

/** SVG path for a line with gaps where y is null. step=true draws a step line. */
export function sparkPath(points: SparkPoint[], step = false): string {
  let d = ''
  let prev: SparkPoint | null = null
  for (const p of points) {
    if (p.y == null) {
      prev = null
      continue
    }
    if (!prev) {
      d += `M${p.x.toFixed(1)},${p.y.toFixed(1)}`
    } else if (step) {
      d += `H${p.x.toFixed(1)}V${p.y.toFixed(1)}`
    } else {
      d += `L${p.x.toFixed(1)},${p.y.toFixed(1)}`
    }
    prev = p
  }
  return d
}

// ---- Range selection and long-range history (#755) ----

/** The memory ring in the API covers this long (api/queue_history.go). */
export const RING_SECONDS = 6 * 3600

/** Ranges the in-memory ring can serve; the only ones offered when history is not configured. */
export const RING_RANGES: RangeOption[] = [
  { key: '1h', label: '1 hour', seconds: 3600 },
  { key: '6h', label: '6 hours', seconds: RING_SECONDS },
]

/** The Prometheus queries behind the long ranges, by the key used in `PromQueueSeries`. */
export const QUEUE_HISTORY_QUERIES = {
  pending: 'queue-pending',
  ackPending: 'queue-ack-pending',
  redelivered: 'queue-redelivered',
  replicas: 'knight-replicas',
  readyReplicas: 'knight-ready-replicas',
} as const

export type PromQueueSeries = Record<keyof typeof QUEUE_HISTORY_QUERIES, HistoryResponse | null | undefined>

/** Whether the history index lists every query a Prometheus-backed range needs. */
export function queueQueriesListed(index: HistoryIndex | null | undefined): boolean {
  return Object.values(QUEUE_HISTORY_QUERIES).every(q => queryListed(index, q))
}

/**
 * Ranges for the picker: the ring ranges, plus the longer ranges the server
 * allows when history is configured and has the queue queries.
 */
export function queueRangeOptions(index: HistoryIndex | null | undefined): RangeOption[] {
  if (!queueQueriesListed(index)) return RING_RANGES
  // Stryker disable next-line OptionalChaining: queueQueriesListed is only true for a non-null index
  return [...RING_RANGES, ...rangeOptions(index?.limits)]
}

/** Query window for a range of up to 6 hours: 1 minute steps (the scrape interval) up to an hour, 5 minutes above. */
export function shortWindow(range: RangeOption, nowMs: number, limits?: HistoryLimits | null): HistoryWindow {
  let step = range.seconds <= 3600 ? 60 : 300
  if (limits) step = Math.min(Math.max(step, limits.minStepSeconds), limits.maxStepSeconds)
  const nowSec = Math.floor(nowMs / 1000)
  const to = (Math.floor(nowSec / step) + 1) * step
  return { start: to - range.seconds + step, end: to, step, from: to - range.seconds, to }
}

/** Whether the ring has samples reaching back over (most of) the range, for every knight with history. */
export function ringCovers(ring: KnightQueueHistory[], rangeSeconds: number, nowMs: number): boolean {
  if (rangeSeconds > RING_SECONDS) return false
  const withSamples = ring.filter(h => h.samples.length > 0)
  // Stryker disable next-line ConditionalExpression: with no samples Math.min() is Infinity, which the isFinite check below rejects too
  if (withSamples.length === 0) return false
  const oldest = Math.min(...withSamples.map(h => Date.parse(h.samples[0].t)))
  return Number.isFinite(oldest) && nowMs - oldest >= rangeSeconds * 1000 * 0.9
}

/**
 * Builds per-knight history from the Prometheus series. Samples are one per step.
 * Scale events: those from the ring (real events) are kept for the window; replica
 * changes in the part of the window the ring does not cover are added as events
 * with source "derived", because Prometheus holds replica counts, not Kubernetes events.
 */
export function promQueueHistory(
  prom: PromQueueSeries,
  ring: KnightQueueHistory[],
  step: number,
): KnightQueueHistory[] {
  type Row = Partial<Record<keyof typeof QUEUE_HISTORY_QUERIES, number>>
  const byKnight = new Map<string, Map<number, Row>>()
  for (const key of Object.keys(QUEUE_HISTORY_QUERIES) as (keyof typeof QUEUE_HISTORY_QUERIES)[]) {
    // Stryker disable next-line ArrayDeclaration: a stray element has no labels, so the knight check below skips it
    for (const s of prom[key]?.series ?? []) {
      const knight = s.labels?.knight
      if (!knight) continue
      const rows = byKnight.get(knight) ?? new Map<number, Row>()
      byKnight.set(knight, rows)
      for (const p of s.points ?? []) {
        const row = rows.get(p.t) ?? {}
        // Several series for one knight (a table label change): keep the highest.
        row[key] = Math.max(row[key] ?? 0, p.v)
        rows.set(p.t, row)
      }
    }
  }
  const ringByKnight = new Map(ring.map(h => [h.knight, h]))
  const out: KnightQueueHistory[] = []
  for (const knight of [...byKnight.keys()].sort()) {
    const rows = byKnight.get(knight)!
    const r = ringByKnight.get(knight)
    const maxReplicas = latestMaxReplicas(r)
    const samples: QueueSample[] = []
    for (const t of [...rows.keys()].sort((a, b) => a - b)) {
      const row = rows.get(t)!
      if (row.replicas == null) continue // no replica count, no sample: never a false zero
      samples.push({
        t: new Date(t * 1000).toISOString(),
        pending: row.pending ?? null,
        ackPending: row.ackPending ?? null,
        redelivered: row.redelivered ?? null,
        waiting: null,
        replicas: row.replicas,
        readyReplicas: row.readyReplicas ?? 0,
        ...(maxReplicas != null ? { maxReplicas } : {}),
      })
    }
    if (samples.length === 0) continue
    const first = Date.parse(samples[0].t)
    const ringStart = r?.samples.length ? Date.parse(r.samples[0].t) : Infinity
    // Stryker disable next-line ArrayDeclaration: a stray element has no valid t, so the filter drops it
    const events: ScaleEvent[] = (r?.events ?? []).filter(e => Date.parse(e.t) >= first)
    for (let i = 1; i < samples.length; i++) {
      const prev = samples[i - 1]
      const cur = samples[i]
      const gap = (Date.parse(cur.t) - Date.parse(prev.t)) / 1000
      if (cur.replicas === prev.replicas || gap > step * 1.5 || Date.parse(cur.t) >= ringStart) continue
      events.push({
        t: cur.t,
        // Stryker disable next-line EqualityOperator: equal replica counts were skipped by the check above, so > and >= agree
        direction: cur.replicas > prev.replicas ? 'up' : 'down',
        from: prev.replicas,
        to: cur.replicas,
        reason: 'replica count changed (derived from the replica series)',
        source: 'derived',
      })
    }
    events.sort((a, b) => Date.parse(a.t) - Date.parse(b.t))
    out.push({
      knight,
      intervalSeconds: step,
      retentionSeconds: Math.round((Date.parse(samples[samples.length - 1].t) - first) / 1000),
      samples,
      events,
      grafanaUrl: r?.grafanaUrl,
    })
  }
  return out
}
