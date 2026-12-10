import { describe, it, expect } from 'vitest'
import { historyUrl, historyWindow, queryListed, quantileSeries, rangeOptions, segments, stepQuantileSeries, chainSuccessRates, chainUsageUrl, chainCostSeries, type HistoryIndex } from './history'

const limits = { maxRangeSeconds: 90 * 86400, minStepSeconds: 15, maxStepSeconds: 7 * 86400, maxPoints: 1000 }

describe('rangeOptions', () => {
  it('offers 24h, 7d and the longest range the server reports', () => {
    expect(rangeOptions(limits).map((o) => o.key)).toEqual(['24h', '7d', '90d'])
  })
  it('does not repeat 7d when that is the longest', () => {
    expect(rangeOptions({ maxRangeSeconds: 7 * 86400 }).map((o) => o.key)).toEqual(['24h', '7d'])
  })
})

describe('historyWindow', () => {
  const now = new Date(2026, 2, 5, 14, 37, 20).getTime() // local time
  const [, d7, d90] = rangeOptions(limits)
  const mid = (daysBack: number) => new Date(2026, 2, 5 - daysBack).getTime() / 1000
  it('7 days: first bucket is local midnight 6 days ago, last bucket is the current hour', () => {
    const w = historyWindow(d7, now, limits)
    expect(w.from).toBe(mid(6))
    expect(w.step).toBe(3600)
    expect(w.start).toBe(w.from + 3600) // the first point totals the first bucket
    expect(w.to).toBeGreaterThan(now / 1000) // includes the current partial hour
    expect(w.to - now / 1000).toBeLessThanOrEqual(3600)
    expect((w.to - w.from) % 3600).toBe(0)
  })
  it('90 days: one bucket per calendar day, ending at the next local midnight', () => {
    const w = historyWindow(d90, now, limits)
    expect(w.step).toBe(86400)
    expect(w.from).toBe(new Date(2026, 2, 5 - 89).getTime() / 1000)
    expect(w.to).toBe(new Date(2026, 2, 6).getTime() / 1000) // today's bucket is the last
    expect(w.end).toBe(w.to)
    expect(w.end - w.start).toBeLessThanOrEqual(limits.maxRangeSeconds)
  })
  it('90 days: the last bucket contains now after a spring-forward change (New York)', () => {
    const prev = process.env.TZ
    process.env.TZ = 'America/New_York'
    try {
      const n = new Date('2026-04-15T16:00:00Z').getTime() // 12:00 local, after the 2026-03-08 change
      const w = historyWindow(d90, n, limits)
      const nowSec = n / 1000
      expect(w.to - w.step).toBeLessThanOrEqual(nowSec)
      expect(w.to).toBeGreaterThan(nowSec)
      expect((w.to - w.from) % w.step).toBe(0)
      expect(w.end).toBe(w.to)
    } finally {
      if (prev === undefined) delete process.env.TZ
      else process.env.TZ = prev
    }
  })
  it('24 hours: ends at the next step and spans exactly 24h of buckets', () => {
    const w = historyWindow(rangeOptions(limits)[0], now, limits)
    expect(w.to % 900).toBe(0)
    expect(w.to).toBeGreaterThan(now / 1000)
    expect(w.to - w.from).toBe(86400)
    expect(w.start).toBe(w.from + 900)
  })
  it('clamps to the server maximum when a DST change makes the range longer', () => {
    // Pretend the server's limit is a little under the calendar window (as after a fall-back change).
    const tight = { ...limits, maxRangeSeconds: 89 * 86400 + 23 * 3600 }
    const w = historyWindow(d90, now, tight)
    expect(w.end - w.start).toBeLessThanOrEqual(tight.maxRangeSeconds)
    expect(w.from).toBe(w.start - w.step)
  })
})

describe('historyUrl', () => {
  it('adds table and knight, skipping the "none" table', () => {
    const w = { start: 1, end: 2, step: 3 }
    expect(historyUrl('duration', w, { table: 'dev', knight: 'galahad' })).toBe('/api/history/duration?start=1&end=2&step=3&table=dev&knight=galahad')
    expect(historyUrl('queue-wait', w, { table: 'none' })).toBe('/api/history/queue-wait?start=1&end=2&step=3')
  })
})

describe('queryListed', () => {
  const idx = (queries: HistoryIndex['queries'], configured = true): HistoryIndex => ({ configured, queries, limits })
  it('requires the query to be listed and not unavailable', () => {
    const i = idx([{ name: 'duration', description: '', unit: 'seconds', available: true }, { name: 'queue-wait', description: '', unit: 'seconds', available: false }])
    expect(queryListed(i, 'duration')).toBe(true)
    expect(queryListed(i, 'queue-wait')).toBe(false)
    expect(queryListed(i, 'cost')).toBe(false)
    expect(queryListed(null, 'duration')).toBe(false)
    expect(queryListed(idx([], false), 'duration')).toBe(false)
  })
})

describe('quantileSeries', () => {
  it('draws each point at the start of its bucket (the server totals the step before t)', () => {
    const s = quantileSeries({ query: 'duration', unit: 'seconds', start: 0, end: 0, step: 86400, series: [
      { labels: { quantile: '0.5' }, points: [{ t: 172800, v: 1 }] },
    ] })
    expect(s[0].points).toEqual([{ t: 86400, v: 1 }])
  })
  it('labels p50 and p95 and drops empty series', () => {
    const s = quantileSeries({ query: 'duration', unit: 'seconds', start: 0, end: 1, step: 1, series: [
      { labels: { quantile: '0.95' }, points: [{ t: 1, v: 2 }] },
      { labels: { quantile: '0.5' }, points: [{ t: 1, v: 1 }] },
      { labels: { quantile: '0.99' }, points: [] },
    ] })
    expect(s.map((x) => x.label)).toEqual(['p50', 'p95'])
  })
})

describe('segments', () => {
  it('breaks where steps are missing, never filling zeros', () => {
    const segs = segments([{ t: 0, v: 1 }, { t: 60, v: 2 }, { t: 240, v: 3 }], 60)
    expect(segs.map((s) => s.length)).toEqual([2, 1])
    expect(segs.flat().every((p) => p.v > 0)).toBe(true)
  })
})

describe('chain trend helpers', () => {
  const resp = (series: { labels: Record<string, string>; points: { t: number; v: number }[] }[]) => ({ query: 'x', unit: '', start: 0, end: 0, step: 86400, series })

  it('stepQuantileSeries gives one line per step for one quantile', () => {
    const out = stepQuantileSeries(resp([
      { labels: { step: 'build', quantile: '0.5' }, points: [{ t: 172800, v: 10 }] },
      { labels: { step: 'build', quantile: '0.95' }, points: [{ t: 172800, v: 30 }] },
      { labels: { step: 'a', quantile: '0.5' }, points: [{ t: 172800, v: 5 }] },
    ]), '0.5')
    expect(out.map((s) => s.label)).toEqual(['a', 'build'])
    expect(out[1].points).toEqual([{ t: 86400, v: 10 }])
  })

  it('chainSuccessRates counts only succeeded as success and skips empty buckets', () => {
    const rates = chainSuccessRates(resp([
      { labels: { chain: 'c', status: 'succeeded' }, points: [{ t: 172800, v: 2 }] },
      { labels: { chain: 'c', status: 'failed' }, points: [{ t: 172800, v: 1 }, { t: 259200, v: 1 }] },
      { labels: { chain: 'c', status: 'partially_succeeded' }, points: [{ t: 172800, v: 1 }] },
      { labels: { chain: 'd', status: 'succeeded' }, points: [{ t: 172800, v: 0 }] },
    ]))
    expect(rates.get('c')).toEqual([{ t: 86400, v: 0.5 }, { t: 172800, v: 0 }])
    expect(rates.has('d')).toBe(false)
  })

  it('chainSuccessRates subtracts no-op runs from succeeded and total', () => {
    const runs = resp([
      { labels: { chain: 'c', status: 'succeeded' }, points: [{ t: 172800, v: 3 }, { t: 259200, v: 2 }] },
      { labels: { chain: 'c', status: 'failed' }, points: [{ t: 172800, v: 1 }] },
      { labels: { chain: 'n', status: 'succeeded' }, points: [{ t: 172800, v: 2 }] },
    ])
    const noop = resp([
      { labels: { chain: 'c' }, points: [{ t: 172800, v: 1 }, { t: 259200, v: 2 }] },
      { labels: { chain: 'n' }, points: [{ t: 172800, v: 2 }] },
    ])
    const rates = chainSuccessRates(runs, noop)
    expect(rates.get('c')).toEqual([{ t: 86400, v: 2 / 3 }])
    expect(rates.has('n')).toBe(false)
  })

  it('chainUsageUrl asks for one chain by day and clamps to 30 days', () => {
    const to = Date.UTC(2026, 11, 10) / 1000
    const u = chainUsageUrl({ from: to - 90 * 86400, to }, 'nightly', 'dev', 'Europe/Berlin')
    const p = new URL(u, 'http://x').searchParams
    expect(p.get('chain')).toBe('nightly')
    expect(p.get('groupBy')).toBe('chain')
    expect(p.get('bucket')).toBe('day')
    expect(p.get('table')).toBe('dev')
    expect(p.get('tz')).toBe('Europe/Berlin')
    expect(p.get('start')).toBe('2026-11-10T00:00:00Z')
    expect(p.get('end')).toBe('2026-12-10T00:00:00Z')
  })

  it('chainCostSeries keeps only rows of the asked chain (group.chain), takes the usage figure as is and divides by runs', () => {
    const { cost, perRun } = chainCostSeries({ rows: [
      { bucket: '2026-12-08T00:00:00Z', group: { chain: 'c' }, costUSD: 3, runs: 2 },
      { bucket: '2026-12-09T00:00:00Z', group: { chain: 'c' }, costUSD: 1, runs: 0 },
      { bucket: '2026-12-09T00:00:00Z', group: { chain: 'other' }, costUSD: 9, runs: 1 },
    ] }, 'c')
    expect(cost[0].points.map((p) => p.v)).toEqual([3, 1])
    expect(perRun[0].points.map((p) => p.v)).toEqual([1.5])
    expect(chainCostSeries(null, 'c')).toEqual({ cost: [], perRun: [] })
  })
})
