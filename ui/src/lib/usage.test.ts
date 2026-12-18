import { describe, it, expect, vi } from 'vitest'
import { USAGE_RANGES, cost, dayHasData, group, isSuccess, successRates, sumSeries, tokenSeries, totalSeries, usageSeries, usageUrl, usageWindow } from './usage'
import { USAGE_NOW, usageByKnight, usageByStatus, usageEmpty } from '../test/fixtures/usage'

const w = usageWindow(7, USAGE_NOW)
const D = 86400
const feb25 = Date.parse('2026-02-25T00:00:00Z') / 1000
const iso = (t: number) => new Date(t * 1000).toISOString()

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

describe('usage ranges and URL details', () => {
  it('offers 7, 14 and 28 days with their keys and labels', () => {
    expect(USAGE_RANGES.map((r) => [r.key, r.label, r.seconds])).toEqual([
      ['7d', '7 days', 7 * D],
      ['14d', '14 days', 14 * D],
      ['28d', '28 days', 28 * D],
    ])
  })
  it('sends the window as full UTC timestamps, and leaves out unset parameters', () => {
    const u = usageUrl(w)
    expect(u).toContain('start=2026-02-23T00%3A00%3A00Z')
    expect(u).toContain('end=2026-03-02T00%3A00%3A00Z')
    expect(new URL(u, 'http://x').searchParams.get('end')).toBe('2026-03-02T00:00:00Z')
    expect(u).not.toContain('table=')
    expect(u).not.toContain('knight=')
    expect(u).not.toContain('groupBy=')
  })
  it('omits tz when the browser reports no time zone', () => {
    const spy = vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => ({ resolvedOptions: () => ({}) }) as unknown as Intl.DateTimeFormat)
    try {
      expect(usageUrl(w)).not.toContain('tz=')
    } finally {
      spy.mockRestore()
    }
  })
})

describe('dayHasData boundaries', () => {
  it('counts a day that ends exactly at the oldest record as having no data', () => {
    const oldest = iso(w.days[3])
    expect(dayHasData(w, 2, oldest)).toBe(false)
    expect(dayHasData(w, 3, oldest)).toBe(true)
  })
})

describe('usageSeries edges', () => {
  const oldest = '2026-01-01T00:00:00Z'
  it('keeps a row on the first day of the window', () => {
    const r = { oldestRecordAt: oldest, rows: [{ bucket: iso(w.days[0]), group: { knight: 'a' }, costUSD: 4 }] }
    expect(usageSeries(r, w, cost, group('knight'))).toEqual([
      { key: 'a', label: 'a', points: w.days.map((t, i) => ({ t, v: i === 0 ? 4 : 0 })) },
    ])
  })
  it('ignores rows just before the window and at its end', () => {
    const r = {
      oldestRecordAt: oldest,
      rows: [
        { bucket: iso(w.days[0] - D), group: { knight: 'x' }, costUSD: 9 },
        { bucket: iso(w.end), group: { knight: 'y' }, costUSD: 9 },
      ],
    }
    expect(usageSeries(r, w, cost, group('knight'))).toEqual([])
  })
  it('orders the series by key, not by first appearance', () => {
    const r = {
      oldestRecordAt: oldest,
      rows: [
        { bucket: iso(w.days[1]), group: { knight: 'zed' }, costUSD: 1 },
        { bucket: iso(w.days[1]), group: { knight: 'alpha' }, costUSD: 2 },
      ],
    }
    expect(usageSeries(r, w, cost, group('knight')).map((s) => s.key)).toEqual(['alpha', 'zed'])
  })
  it('groups a row without a group under "none" and does not throw on it', () => {
    const r = { oldestRecordAt: oldest, rows: [{ bucket: iso(w.days[1]), costUSD: 3 }] }
    expect(usageSeries(r, w, cost, group('knight')).map((s) => s.key)).toEqual(['none'])
    expect(group('status')({ bucket: 'x' })).toBe('none')
  })
  it('labels the total line "Total" unless told otherwise', () => {
    expect(totalSeries(usageByKnight, w, cost).map((s) => [s.key, s.label])).toEqual([['Total', 'Total']])
    expect(totalSeries(usageByKnight, w, cost, 'All')[0].key).toBe('All')
  })
})

describe('tokenSeries edges', () => {
  it('fills a token type with no records with zeros on the days that have data', () => {
    const resp = { oldestRecordAt: iso(w.days[3]), rows: [{ bucket: iso(w.days[4]), group: { knight: 'a' }, tokens: { input: 5 } }] }
    const s = tokenSeries(resp, w)
    expect(s[3].label).toBe('Cache write')
    expect(s[3].points).toEqual(w.days.slice(3).map((t) => ({ t, v: 0 })))
  })
  it('treats a row without tokens or without a group as zero, and does not throw', () => {
    const oldest = iso(w.days[0])
    expect(() => tokenSeries({ oldestRecordAt: oldest, rows: [{ bucket: iso(w.days[0]), group: { knight: 'a' }, costUSD: 1 }] }, w)).not.toThrow()
    const noGroup = { oldestRecordAt: oldest, rows: [{ bucket: iso(w.days[0]), costUSD: 1 }] }
    expect(() => tokenSeries(noGroup, w, 'a')).not.toThrow()
    expect(tokenSeries(noGroup, w, 'a')[0].points.map((p) => p.v)).toEqual([0, 0, 0, 0, 0, 0, 0])
  })
})

describe('isSuccess', () => {
  it.each(['succeeded', 'success', 'completed', 'complete', 'ok', 'done', 'SUCCESS', 'Done'])('counts "%s" as a success', (s) => {
    expect(isSuccess(s)).toBe(true)
  })
  it.each(['failed', 'not ok', 'okay', 'ok ', 'done-ish', 'succeeded!', 'pending', ''])('does not count "%s" as a success', (s) => {
    expect(isSuccess(s)).toBe(false)
  })
})

describe('successRates edges', () => {
  it('is null for every day with no response, and does not throw on rows without a group', () => {
    expect(successRates(null, w)).toEqual([null, null, null, null, null, null, null])
    expect(successRates(undefined, w)).toEqual([null, null, null, null, null, null, null])
    const resp = { oldestRecordAt: iso(w.days[0]), rows: [{ bucket: iso(w.days[1]), tasks: 2 }] }
    expect(successRates(resp, w)[1]).toBe(0)
    expect(successRates(resp, w, 'galahad')[1]).toBeNull()
  })
  it('counts rows on the first day of the window, and ignores rows outside it', () => {
    const resp = {
      oldestRecordAt: iso(w.days[0]),
      rows: [
        { bucket: iso(w.days[0]), tasks: 4, group: { status: 'succeeded' } },
        { bucket: iso(w.days[0]), tasks: 4, group: { status: 'failed' } },
        { bucket: iso(w.days[0] - D), tasks: 5, group: { status: 'succeeded' } },
      ],
    }
    expect(successRates(resp, w)[0]).toBe(0.5)
  })
})
