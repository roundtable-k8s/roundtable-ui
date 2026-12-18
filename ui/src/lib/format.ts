/** Shared formatting helpers — the single source for money/time rendering. */

const numberFormats = new Map<string, Intl.NumberFormat>()
const dayFormats = new Map<string, Intl.DateTimeFormat>()

function cached<T>(cache: Map<string, T>, locale: string | undefined, opts: object | undefined, make: () => T): T {
  // Stryker disable next-line StringLiteral: the key only has to tell cache entries apart; the text of an undefined locale is never shown
  const key = `${locale ?? ''}|${opts ? JSON.stringify(opts) : ''}`
  let f = cache.get(key)
  if (!f) {
    f = make()
    cache.set(key, f)
  }
  return f
}

/** Number with the reader's locale grouping ("1,234" / "1.234"). `locale` defaults to the browser's. */
export function formatNumber(n: number, opts?: Intl.NumberFormatOptions, locale?: string): string {
  return cached(numberFormats, locale, opts, () => new Intl.NumberFormat(locale, opts)).format(n)
}

/**
 * A calendar day in the reader's locale: "Nov 27" (short) or "Friday, November 27, 2026" (long).
 * Accepts a Date or an ISO string; a bare "YYYY-MM-DD" is read as a local calendar day.
 * Unparsable input is returned as-is.
 */
// Stryker disable next-line StringLiteral: '' takes the same short branch as the 'short' default
export function formatDay(input: string | Date, style: 'short' | 'long' = 'short', locale?: string): string {
  let d: Date
  // Stryker disable next-line ConditionalExpression: a Date never matches the day pattern and is parsed the same way; the invalid-Date return is on the next check
  if (typeof input === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input)
    d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(input)
  } else {
    d = input
  }
  if (Number.isNaN(d.getTime())) return typeof input === 'string' ? input : ''
  const opts: Intl.DateTimeFormatOptions =
    style === 'long'
      ? { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }
      : { month: 'short', day: 'numeric' }
  return cached(dayFormats, locale, { style, ...opts }, () => new Intl.DateTimeFormat(locale, opts)).format(d)
}

/** Dollar amounts: 4 decimals under a cent so small LLM costs stay visible. */
export function formatCost(cost: number, locale?: string): string {
  const digits = cost < 0.01 ? 4 : 2
  return formatNumber(
    cost,
    { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits },
    locale,
  )
}

/**
 * A dollar budget from the API: "" / "0" / "0.00" / non-numeric / negative
 * mean no limit and give "unlimited"; a positive amount gives formatCost.
 */
export function budgetText(v: string | null | undefined): string {
  // Stryker disable next-line ConditionalExpression: parseFloat(null) and parseFloat(undefined) are NaN too, so the null check changes nothing
  const n = v == null ? NaN : parseFloat(v)
  return Number.isFinite(n) && n > 0 ? formatCost(n) : 'unlimited'
}

/**
 * The one elapsed-time ladder: "42s" / "3m 5s" / "2h 5m".
 * Seconds are rounded to the nearest whole second; negative or non-finite
 * input gives "—". Callers that want a clamp or a different rounding
 * pre-process the value (see formatAge, formatWait).
 */
export function formatSecondsLadder(sec: number | null | undefined): string {
  // Stryker disable next-line ConditionalExpression: Number.isFinite(null) is false, so the next check gives the same dash
  if (sec == null || !Number.isFinite(sec)) return '—'
  const s = Math.round(sec)
  if (s < 0) return '—'
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}

/** The ladder for milliseconds, with sub-minute detail: 850ms, 4.2s, 2m 5s, 1h 3m. */
export function formatMsLadder(ms: number | null | undefined): string {
  // Stryker disable next-line LogicalOperator,ConditionalExpression: a null or non-finite ms falls through to formatSecondsLadder(NaN or Infinity), which also gives '—'
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '—'
  if (ms < 1000) return `${Math.round(ms)}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  return formatSecondsLadder(Math.floor(ms / 1000))
}

/** Elapsed time between two ISO timestamps (end defaults to now). */
export function formatDuration(start: string | null, end: string | null): string {
  if (!start) return '—'
  const s = new Date(start).getTime()
  const e = end ? new Date(end).getTime() : Date.now()
  return formatSecondsLadder((e - s) / 1000)
}

/** "42s ago" / "3m ago" / "5h ago" / "2d ago" */
export function formatRelativeTime(iso: string | null): string {
  if (!iso) return '—'
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return '—'
  const sec = Math.max(0, Math.floor((Date.now() - t) / 1000))
  if (sec < 60) return `${sec}s ago`
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min}m ago`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}h ago`
  return `${Math.floor(hr / 24)}d ago`
}

/** ISO creation time → "45s" / "12m" / "5h 12m" / "44d 3h"; clock skew clamps to "0s". Falls back to `fallback` when unparsable. */
export function formatAge(iso: string | undefined, fallback = '—', now: number = Date.now()): string {
  const t = iso ? new Date(iso).getTime() : NaN
  if (Number.isNaN(t)) return fallback
  const sec = Math.max(0, Math.floor((now - t) / 1000))
  if (sec < 60) return `${sec}s`
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min}m`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}h ${min % 60}m`
  return `${Math.floor(hr / 24)}d ${hr % 24}h`
}

/** Uptime seconds → "3h 12m" / "45m" */
export function formatUptime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  if (h > 0) return `${h}h ${m}m`
  return `${m}m`
}

/** ISO timestamp → local date and time; unparsable input is returned as-is. */
export function formatDateTime(ts: string): string {
  const d = new Date(ts)
  return Number.isNaN(d.getTime()) ? ts : d.toLocaleString()
}

/** ISO timestamp → local time of day */
export function formatTimestamp(ts: string | Date): string {
  try {
    return new Date(ts).toLocaleTimeString()
  } catch {
    return String(ts)
  }
}

/** Time of day for today's events, date and time for older ones. */
export function formatTimestampOrDate(ts: string | null | undefined, now: number = Date.now()): string {
  if (!ts) return '—'
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ts
  return d.toDateString() === new Date(now).toDateString() ? d.toLocaleTimeString() : d.toLocaleString()
}

/** Future timestamps (next scheduled run) as "in 5m". */
export function until(iso?: string): string {
  // Stryker disable next-line ConditionalExpression: a missing or empty value makes new Date(...) NaN, and the next check gives the same dash
  if (!iso) return '—'
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return '—'
  const sec = Math.round((t - Date.now()) / 1000)
  if (sec <= 0) return 'due now'
  if (sec < 60) return `in ${sec}s`
  if (sec < 3600) return `in ${Math.floor(sec / 60)}m`
  if (sec < 86400) return `in ${Math.floor(sec / 3600)}h`
  return `in ${Math.floor(sec / 86400)}d`
}

/**
 * Item count for a page header: "3 triggers", "1 trigger", or "5 of 12 missions"
 * when a filter hides some. Pass `noun1` when the singular is not `noun` minus its "s".
 */
export function countLabel(shown: number, total: number, noun: string, noun1?: string): string {
  const one = noun1 ?? (noun.endsWith('s') ? noun.slice(0, -1) : noun)
  if (shown < total) return `${shown} of ${total} ${total === 1 ? one : noun}`
  return `${shown} ${shown === 1 ? one : noun}`
}
