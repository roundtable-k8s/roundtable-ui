import { describe, it, expect } from 'vitest'
import { historyUrl, historyWindow, queryListed, quantileSeries, rangeOptions, segments, type HistoryIndex } from './history'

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
