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
  it('starts multi-day ranges at local midnight and steps whole hours', () => {
    const w = historyWindow(d7, now, limits)
    expect(w.start).toBe(new Date(2026, 2, 5 - 6).getTime() / 1000)
    expect(w.step).toBe(3600)
    expect(new Date(w.start * 1000).getHours()).toBe(0)
  })
  it('steps long ranges by a day within the point limit', () => {
    const w = historyWindow(d90, now, limits)
    expect(w.step).toBe(86400)
    expect(new Date(w.start * 1000).getHours()).toBe(0)
    expect((w.end - w.start) / w.step + 1).toBeLessThanOrEqual(1000)
  })
  it('floors end to the minute and aligns 24h to the step', () => {
    const w = historyWindow(rangeOptions(limits)[0], now, limits)
    expect(w.end % 60).toBe(0)
    expect(w.start % w.step).toBe(0)
    expect(w.end - w.start).toBeGreaterThanOrEqual(86400)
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
