import { describe, it, expect } from 'vitest'
import { historyUrl, historyWindow, queryListed, quantileSeries, rangeOptions, segments, labelSeries, stepQuantileSeries, chainSuccessRates, chainUsageUrl, chainCostSeries, type HistoryIndex, type HistoryResponse, type HistorySeries } from './history'
import type { UsageResponse } from './usage'

const limits = { maxRangeSeconds: 90 * 86400, minStepSeconds: 15, maxStepSeconds: 7 * 86400, maxPoints: 1000 }

describe('rangeOptions', () => {
  it('offers 24h, 7d and the longest range the server reports', () => {
    expect(rangeOptions(limits).map((o) => o.key)).toEqual(['24h', '7d', '90d'])
  })
  it('labels the options', () => {
    expect(rangeOptions(limits).map((o) => o.label)).toEqual(['24 hours', '7 days', '90 days'])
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
  it('24 hours: the window ends at the next 15-minute step after now', () => {
    const w = historyWindow(rangeOptions(limits)[0], now, limits)
    expect(w.to - now / 1000).toBeGreaterThan(0)
    expect(w.to - now / 1000).toBeLessThanOrEqual(900)
  })
  it('step follows the default and the limits', () => {
    expect(historyWindow(rangeOptions()[0], now).step).toBe(900)
    expect(historyWindow(d7, now).step).toBe(3600)
    expect(historyWindow(rangeOptions()[0], now, { ...limits, maxStepSeconds: 600 }).step).toBe(600)
    expect(historyWindow(rangeOptions()[0], now, { ...limits, minStepSeconds: 1200 }).step).toBe(1200)
  })
  it('clamps the start to maxRangeSeconds exactly, with the first bucket one step before it', () => {
    const w = historyWindow(d90, now, { ...limits, maxRangeSeconds: 80 * 86400 })
    expect(w.step).toBe(86400)
    expect(w.to - w.start).toBe(80 * 86400)
    expect(w.from).toBe(w.start - w.step)
  })
  it('steps up until the points fit maxPoints, and stops at maxStepSeconds', () => {
    const day = rangeOptions()[0]
    expect(historyWindow(day, now, { ...limits, maxPoints: 96 }).step).toBe(900) // exactly 96 points fit
    expect(historyWindow(day, now, { ...limits, maxPoints: 95 }).step).toBe(1800)
    expect(historyWindow(d7, now, { ...limits, maxPoints: 1, maxStepSeconds: 3600 }).step).toBe(3600)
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

describe('queryListed without a query list', () => {
  it('is false and does not throw when the index has no queries', () => {
    expect(queryListed({ configured: true } as unknown as HistoryIndex, 'duration')).toBe(false)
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

describe('quantileSeries labels', () => {
  const resp = (series: unknown[]) => ({ query: 'q', unit: '', start: 0, end: 1, step: 1, series }) as unknown as HistoryResponse
  it('labels other quantiles from their value, keeping the raw key', () => {
    const s = quantileSeries(resp([{ labels: { quantile: '0.99' }, points: [{ t: 1, v: 1 }] }]))
    expect(s).toEqual([{ key: '0.99', label: 'p99', points: [{ t: 0, v: 1 }] }])
  })
  it('names a series without labels "value" and skips series without points', () => {
    const s = quantileSeries(resp([
      { labels: undefined, points: [{ t: 1, v: 1 }] },
      { points: undefined },
    ]))
    expect(s).toEqual([{ key: 'value', label: 'value', points: [{ t: 0, v: 1 }] }])
  })
})

describe('segments', () => {
  it('breaks where steps are missing, never filling zeros', () => {
    const segs = segments([{ t: 0, v: 1 }, { t: 60, v: 2 }, { t: 240, v: 3 }], 60)
    expect(segs.map((s) => s.length)).toEqual([2, 1])
    expect(segs.flat().every((p) => p.v > 0)).toBe(true)
  })
  it('keeps a gap of exactly 1.5 steps in one run and breaks just above it', () => {
    expect(segments([{ t: 0, v: 1 }, { t: 90, v: 1 }], 60).map((s) => s.length)).toEqual([2])
    expect(segments([{ t: 0, v: 1 }, { t: 91, v: 1 }], 60).map((s) => s.length)).toEqual([1, 1])
  })
  it('drops points whose value or time is not finite, and sorts the rest by time', () => {
    const segs = segments([{ t: 120, v: 3 }, { t: 0, v: 1 }, { t: 60, v: 2 }, { t: 60, v: NaN }, { t: NaN, v: 1 }, { t: Infinity, v: 1 }], 60)
    expect(segs).toEqual([[{ t: 0, v: 1 }, { t: 60, v: 2 }, { t: 120, v: 3 }]])
  })
})

describe('labelSeries', () => {
  const resp = (series: unknown[]) => ({ query: 'q', unit: '', start: 0, end: 0, step: 60, series }) as unknown as HistoryResponse
  it('skips series without points and names a series without the label "none"', () => {
    const out = labelSeries(resp([
      { labels: undefined, points: [{ t: 120, v: 1 }] },
      { labels: { outcome: 'ok' }, points: [] },
      { labels: { outcome: 'ok' } },
    ]), 'outcome')
    expect(out).toEqual([{ key: 'none', label: 'none', points: [{ t: 60, v: 1 }] }])
  })
  it('merges series of one value and sorts the points by time', () => {
    const out = labelSeries(resp([
      { labels: { outcome: 'ok' }, points: [{ t: 240, v: 1 }] },
      { labels: { outcome: 'ok' }, points: [{ t: 120, v: 2 }] },
    ]), 'outcome')
    expect(out[0].points.map((p) => p.t)).toEqual([60, 180])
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

  it('stepQuantileSeries skips series without points or labels, and names a missing step "none"', () => {
    const bad = (x: object) => x as unknown as { labels: Record<string, string>; points: { t: number; v: number }[] }
    const out = stepQuantileSeries(resp([
      bad({ labels: { quantile: '0.5', step: '' }, points: [{ t: 172800, v: 4 }] }),
      bad({ labels: { quantile: '0.5' }, points: [] }),
      bad({ labels: undefined, points: [{ t: 172800, v: 1 }] }),
      bad({ labels: { quantile: '0.5' } }),
    ]), '0.5')
    expect(out.map((s) => s.label)).toEqual(['none'])
    expect(out[0].points).toEqual([{ t: 86400, v: 4 }])
  })

  it('chainSuccessRates ignores series without a chain and no-op points without a run bucket, and sorts buckets', () => {
    const bad = (x: object) => x as unknown as { labels: Record<string, string>; points: { t: number; v: number }[] }
    const runs = resp([
      bad({ labels: undefined, points: [{ t: 172800, v: 5 }] }),
      { labels: { chain: 'c', status: 'succeeded' }, points: [{ t: 259200, v: 1 }, { t: 172800, v: 1 }] },
    ])
    const noop = resp([
      bad({ labels: undefined, points: [{ t: 172800, v: 1 }] }),
      { labels: { chain: 'z' }, points: [{ t: 172800, v: 1 }] },
      { labels: { chain: 'c' }, points: [{ t: 345600, v: 1 }] },
    ])
    const rates = chainSuccessRates(runs, noop)
    expect([...rates.keys()]).toEqual(['c'])
    expect(rates.get('c')).toEqual([{ t: 86400, v: 1 }, { t: 172800, v: 1 }])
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

  it('chainUsageUrl omits the table and tz when they are not given or are "none"', () => {
    const w = { from: Date.UTC(2026, 11, 9) / 1000, to: Date.UTC(2026, 11, 10) / 1000 }
    const a = new URL(chainUsageUrl(w, 'nightly', 'none'), 'http://x').searchParams
    expect(a.has('table')).toBe(false)
    expect(a.has('tz')).toBe(false)
    const b = new URL(chainUsageUrl(w, 'nightly'), 'http://x').searchParams
    expect(b.has('table')).toBe(false)
    expect(b.has('tz')).toBe(false)
  })

  it('chainCostSeries names and times the series, skips rows without a group, and sorts by time', () => {
    const { cost, perRun } = chainCostSeries({ rows: [
      { bucket: '2026-12-09T00:00:00Z', group: { chain: 'c' }, costUSD: 1, runs: 2 },
      { bucket: '2026-12-08T00:00:00Z', group: { chain: 'c' }, costUSD: 3, runs: 2 },
      { bucket: '2026-12-10T00:00:00Z', group: { chain: 'c' }, runs: 1 },
      { bucket: '2026-12-10T00:00:00Z', group: { chain: 'c' }, costUSD: 4 },
      { bucket: '2026-12-11T00:00:00Z', costUSD: 9, runs: 1 },
    ] } as unknown as UsageResponse, 'c')
    expect(cost).toEqual([{ key: 'cost', label: 'cost', points: [
      { t: Date.UTC(2026, 11, 8) / 1000, v: 3 },
      { t: Date.UTC(2026, 11, 9) / 1000, v: 1 },
      { t: Date.UTC(2026, 11, 10) / 1000, v: 4 },
    ] }])
    expect(perRun).toEqual([{ key: 'perRun', label: 'per run', points: [
      { t: Date.UTC(2026, 11, 8) / 1000, v: 1.5 },
      { t: Date.UTC(2026, 11, 9) / 1000, v: 0.5 },
    ] }])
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
