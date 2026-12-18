import { apiGet, apiGetText, apiGetWithTotal } from './api'
import { nextDelay, retryAfterOf, shouldBackOff } from './backoff'

/** An entry is dropped this long after its last subscriber leaves. */
export const GRACE_MS = 30_000

export interface PolledSnapshot {
  data: unknown
  hasData: boolean
  error: string | null
  errorStatus?: number
  loading: boolean
  updatedAt: number | null
}

/**
 * How an entry fetches. `withTotal` reads X-Total-Count too: the data is then
 * `{ items, total }` (see apiGetWithTotal) and the entry is kept apart from a plain one
 * for the same url. `timeoutMs` overrides the client's default request timeout; when callers
 * of one shared entry give different values, the largest wins, whatever the order, and a
 * caller giving none never changes it. `withTotal` and `text` cannot be combined (entryFor throws).
 */
export interface FetchOptions { withTotal?: boolean; timeoutMs?: number; /** Read the body as text (e.g. markdown), not JSON. */ text?: boolean }

/** The entry key for url fetched with opts. */
function keyOf(url: string, opts?: FetchOptions): string {
  return opts?.withTotal ? `total:${url}` : opts?.text ? `text:${url}` : url
}

const EMPTY: PolledSnapshot = { data: undefined, hasData: false, error: null, loading: true, updatedAt: null }

interface Entry {
  key: string
  url: string
  withTotal: boolean
  text: boolean
  timeoutMs?: number
  snap: PolledSnapshot
  /** Requested interval of each subscriber (<= 0 = one-shot). */
  subs: Map<symbol, number>
  /** Callers of fetchFresh() still waiting; they keep the request alive without polling. */
  waiters: number
  listeners: Set<() => void>
  timer: ReturnType<typeof setTimeout> | null
  timerMs: number
  /** Consecutive failures worth backing off for (429, 5xx, status 0); reset by a success. */
  failures: number
  /** Retry-After of the last failure, ms. */
  retryAfterMs: number
  ctrl: AbortController | null
  inflight: Promise<void> | null
  /** A forced refresh waiting for the running request to finish. */
  queued: Promise<void> | null
  drop: ReturnType<typeof setTimeout> | null
}

const entries = new Map<string, Entry>()

function statusOf(e: unknown): number | undefined {
  const s = (e as { status?: unknown } | null)?.status
  return typeof s === 'number' ? s : undefined
}

function set(en: Entry, patch: Partial<PolledSnapshot>) {
  en.snap = { ...en.snap, ...patch }
  en.listeners.forEach((l) => l())
}

function load(en: Entry): Promise<void> {
  if (en.inflight) return en.inflight
  const ctrl = new AbortController()
  en.ctrl = ctrl
  const init = en.timeoutMs !== undefined ? { signal: ctrl.signal, timeoutMs: en.timeoutMs } : { signal: ctrl.signal }
  const p = Promise.resolve(en.text ? apiGetText(en.url, init) : en.withTotal ? apiGetWithTotal<unknown>(en.url, init) : apiGet<unknown>(en.url, init)).then(
    (data) => {
      if (ctrl.signal.aborted) return
      en.failures = 0
      en.retryAfterMs = 0
      set(en, { data, hasData: true, error: null, errorStatus: undefined, loading: false, updatedAt: Date.now() })
    },
    (e) => {
      if (ctrl.signal.aborted) return
      if (shouldBackOff(e)) { en.failures++; en.retryAfterMs = retryAfterOf(e) } else { en.failures = 0; en.retryAfterMs = 0 }
      set(en, { error: e instanceof Error ? e.message : 'Unknown error', errorStatus: statusOf(e), loading: false })
    },
  ).finally(() => {
    if (en.ctrl === ctrl) { en.ctrl = null; en.inflight = null }
    // Re-arm after every finished request so a back-off applies to the very next poll.
    if (!ctrl.signal.aborted) arm(en)
  })
  en.inflight = p
  return p
}

function abort(en: Entry) {
  en.ctrl?.abort()
  en.ctrl = null
  en.inflight = null
}

/** The smallest positive interval among the subscribers, 0 when none polls. */
function wantedMs(en: Entry): number {
  let ms = 0
  // Stryker disable next-line EqualityOperator: v < ms vs v <= ms only differs for equal values, which give the same minimum
  for (const v of en.subs.values()) if (v > 0 && (ms === 0 || v < ms)) ms = v
  return ms
}

/** Schedule the next poll `nextDelay` from now (interval, backed off after failures). */
function arm(en: Entry) {
  // Stryker disable next-line ConditionalExpression: clearTimeout(null) is a no-op, so always clearing is the same
  if (en.timer) { clearTimeout(en.timer); en.timer = null }
  if (en.timerMs <= 0) return
  en.timer = setTimeout(() => { en.timer = null; void load(en) }, nextDelay(en.timerMs, en.failures, en.retryAfterMs))
}

function syncTimer(en: Entry) {
  const ms = document.hidden ? 0 : wantedMs(en)
  if (ms === en.timerMs) return
  en.timerMs = ms
  arm(en)
}

function scheduleDrop(en: Entry) {
  // Stryker disable next-line ConditionalExpression,LogicalOperator: defensive guard; the drop callback re-checks subs and the entry itself, so an extra timer has no visible effect
  if (en.subs.size > 0 || en.drop) return
  en.drop = setTimeout(() => {
    // Stryker disable next-line ConditionalExpression,LogicalOperator: defensive re-check; entryFor clears the timer on resubscribe and resetPolledStore clears it on reset
    if (en.subs.size === 0 && entries.get(en.key) === en) entries.delete(en.key)
  }, GRACE_MS)
}

function entryFor(url: string, opts?: FetchOptions): Entry {
  // Stryker disable next-line OptionalChaining: opts is always defined once withTotal is truthy
  if (opts?.withTotal && opts?.text) throw new Error(`polledStore: withTotal and text cannot be combined for ${url}`)
  const key = keyOf(url, opts)
  let en = entries.get(key)
  if (!en) {
    en = { key, url, withTotal: !!opts?.withTotal, text: !!opts?.text, snap: EMPTY, subs: new Map(), waiters: 0, listeners: new Set(), timer: null, timerMs: 0, failures: 0, retryAfterMs: 0, ctrl: null, inflight: null, queued: null, drop: null }
    entries.set(key, en)
  }
  // The largest timeout any caller asked for: the request must not depend on subscribe order.
  if (opts?.timeoutMs !== undefined) en.timeoutMs = en.timeoutMs === undefined ? opts.timeoutMs : Math.max(en.timeoutMs, opts.timeoutMs)
  if (en.drop) { clearTimeout(en.drop); en.drop = null }
  return en
}

/**
 * Subscribe to `url`, polled every `intervalMs` (<= 0: fetched once by the first subscriber).
 * The first subscriber starts the fetch, later ones share its result; one request is in
 * flight per url, at the smallest interval any subscriber asked for. Returns the unsubscribe.
 */
export function subscribe(url: string, intervalMs: number, listener: () => void, opts?: FetchOptions): () => void {
  const en = entryFor(url, opts)
  const id = Symbol()
  const first = en.subs.size === 0
  en.subs.set(id, intervalMs)
  en.listeners.add(listener)
  if (first) {
    // A fresh entry loads; one revived from the grace period reloads too unless a request is running.
    if (intervalMs <= 0 || !document.hidden) void load(en)
  }
  syncTimer(en)
  return () => {
    en.subs.delete(id)
    en.listeners.delete(listener)
    syncTimer(en)
    if (en.subs.size === 0) {
      if (en.waiters === 0) abort(en)
      scheduleDrop(en)
    }
  }
}

export function getSnapshot(url: string, opts?: FetchOptions): PolledSnapshot {
  return entries.get(keyOf(url, opts))?.snap ?? EMPTY
}

/**
 * Force a fetch that starts now. A request already running may predate the change the caller
 * just made, so it is not reused: the new fetch starts when it ends, and callers refreshing
 * meanwhile share that one.
 */
export function refresh(url: string, opts?: FetchOptions): Promise<void> {
  const en = entries.get(keyOf(url, opts))
  if (!en) return Promise.resolve()
  if (!en.inflight) return load(en)
  if (!en.queued) {
    const q: Promise<void> = en.inflight.then(() => { en.queued = null; return load(en) })
    en.queued = q
  }
  return en.queued
}

/**
 * The data of `url` when fetched less than `maxAgeMs` ago, else a (shared) fetch of it.
 * Rejects when the last fetch failed or there is no data.
 */
export async function fetchFresh<T>(url: string, maxAgeMs: number, opts?: FetchOptions): Promise<T> {
  const en = entryFor(url, opts)
  const fresh = (s: PolledSnapshot) => s.hasData && s.updatedAt !== null && Date.now() - s.updatedAt < maxAgeMs
  try {
    if (!fresh(en.snap)) {
      en.waiters++
      try { await load(en) } finally { en.waiters-- }
    }
    if (!en.snap.hasData || en.snap.error) throw new Error(en.snap.error ?? 'no data')
    return en.snap.data as T
  } finally {
    scheduleDrop(en)
  }
}

document.addEventListener('visibilitychange', () => {
  for (const en of entries.values()) {
    if (document.hidden) {
      // One-shot requests and fetchFresh() waiters are not tied to the poll, so they run on:
      // nothing would reload them when the tab shows again.
      if (wantedMs(en) > 0 && en.waiters === 0) abort(en)
      syncTimer(en)
    // Stryker disable next-line ConditionalExpression,EqualityOperator: an entry without subscribers has no wanted interval, so the check below does nothing either way
    } else if (en.subs.size > 0) {
      syncTimer(en)
      if (wantedMs(en) > 0) void load(en)
    }
  }
})

/** Test helper: forget every entry and stop their timers. */
export function resetPolledStore() {
  for (const en of entries.values()) {
    abort(en)
    if (en.timer) clearTimeout(en.timer)
    if (en.drop) clearTimeout(en.drop)
  }
  entries.clear()
}
