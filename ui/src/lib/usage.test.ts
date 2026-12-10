import { describe, it, expect } from 'vitest'
import { cost, dayHasData, group, successRates, sumSeries, tokenSeries, totalSeries, usageSeries, usageUrl, usageWindow } from './usage'
import { USAGE_NOW, usageByKnight, usageByStatus, usageEmpty } from '../test/fixtures/usage'

const w = usageWindow(7, USAGE_NOW)
const D = 86400
const feb25 = Date.parse('2026-02-25T00:00:00Z') / 1000

describe('usageWindow / usageUrl', () => {
  it('lists seven local days ending tomorrow midnight', () => {
    expect(w.days).toHaveLength(7)
    expect(w.days[0]).toBe(feb25 - 2 * D)
    expect(w.end).toBe(Date.parse('2026-03-02T00:00:00Z') / 1000)
  })
  it('sends the browser zone as tz, a day bucket and the grouping', () => {
    const u = usageUrl(w, { table: 'dev', groupBy: ['knight', 'status'] })
    expect(u).toContain('/api/usage?')
    expect(u).toContain('bucket=day')
    expect(u).toContain('tz=')
    expect(u).toContain('table=dev')
    expect(u).toContain('groupBy=knight%2Cstatus')
    expect(u).toContain('start=2026-02-23T00%3A00%3A00Z')
    expect(usageUrl(w, { table: 'none' })).not.toContain('table=')
  })
})

describe('dayHasData', () => {
  it('is false for days that end before the oldest record, and for no records at all', () => {
    expect([0, 1, 2, 6].map((i) => dayHasData(w, i, usageByKnight.oldestRecordAt))).toEqual([false, false, true, true])
    expect(dayHasData(w, 6, null)).toBe(false)
  })
})

describe('usageSeries', () => {
  it('puts a zero on days with data but no records, and leaves days before the oldest record out', () => {
    const [lancelot] = usageSeries(usageByKnight, w, cost, group('knight')).filter((s) => s.key === 'lancelot')
    expect(lancelot.points.map((p) => p.t)).toEqual(w.days.slice(2))
    expect(lancelot.points.map((p) => p.v)).toEqual([2.5, 1.5, 0.75, 0, 0])
  })
  it('keeps the cost of a knight that ran one task and scaled to zero on its day', () => {
    const galahad = usageSeries(usageByKnight, w, cost, group('knight')).find((s) => s.key === 'galahad')!
    expect(galahad.points.find((p) => p.t === feb25 + 2 * D)?.v).toBe(1.25)
  })
  it('makes the total equal the sum of the days and of the knights', () => {
    const total = totalSeries(usageByKnight, w, cost)
    expect(sumSeries(total)).toBeCloseTo(6)
    expect(sumSeries(usageSeries(usageByKnight, w, cost, group('knight')))).toBeCloseTo(6)
    expect(total[0].points.map((p) => p.v)).toEqual([2.5, 1.5, 2, 0, 0])
  })
  it('has no series without records', () => {
    expect(usageSeries(usageEmpty, w, cost, group('knight'))).toEqual([])
    expect(usageSeries(null, w, cost, group('knight'))).toEqual([])
  })
  it('ignores rows outside the window', () => {
    const r = { oldestRecordAt: usageByKnight.oldestRecordAt, rows: [{ bucket: '2026-03-05T00:00:00Z', group: { knight: 'x' }, costUSD: 9 }] }
    expect(usageSeries(r, w, cost, group('knight'))).toEqual([])
  })
})

describe('tokenSeries', () => {
  it('gives one series per token type, optionally for one knight', () => {
    const all = tokenSeries(usageByKnight, w)
    expect(all.map((s) => s.label)).toEqual(['Input', 'Output', 'Cache read', 'Cache write'])
    expect(all[0].points.map((p) => p.v)).toEqual([1000, 800, 800, 0, 0])
    const g = tokenSeries(usageByKnight, w, 'galahad')
    expect(g[1].points.map((p) => p.v)).toEqual([0, 0, 200, 0, 0])
  })
})

describe('successRates', () => {
  it('is the share of succeeded tasks per day, null without finished tasks or data', () => {
    expect(successRates(usageByStatus, w, 'galahad')).toEqual([null, null, 0.75, null, 1, null, null])
    expect(successRates(usageByStatus, w, 'lancelot')[4]).toBe(0)
    expect(successRates(usageEmpty, w, 'galahad').every((v) => v === null)).toBe(true)
  })
})
