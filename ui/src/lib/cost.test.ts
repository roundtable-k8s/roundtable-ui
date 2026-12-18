import { describe, it, expect } from 'vitest'
import { bufferCoverage, costPanelCsv, costText, notionalShare, parseUSD, tokenCount, tokensText } from './cost'

describe('cost helpers', () => {
  it('formats costs and falls back to — without data', () => {
    expect(costText('0.750000')).toBe('$0.75')
    expect(costText('0.001200')).toBe('$0.0012')
    expect(costText(undefined)).toBe('—')
    expect(costText('')).toBe('—')
    expect(costText('n/a')).toBe('—')
    expect(parseUSD('0')).toBe(0)
  })

  it('formats token counts', () => {
    expect(tokenCount(950)).toBe('950')
    expect(tokenCount(1500)).toBe('1.5k')
    expect(tokenCount(10000)).toBe('10k')
    expect(tokenCount(12345)).toBe('12.3k')
    expect(tokenCount(100000)).toBe('100k')
    expect(tokenCount(2_500_000)).toBe('2.5M')
    expect(tokensText({ input: 30000, output: 4500 })).toBe('30k in / 4.5k out')
    expect(tokensText(undefined)).toBe('—')
    expect(tokensText(null)).toBe('—')
  })

  it('switches units at the exact boundaries and keeps two decimals below 10k', () => {
    expect(tokenCount(999)).toBe('999')
    expect(tokenCount(1000)).toBe('1k')
    expect(tokenCount(1234)).toBe('1.23k')
    expect(tokenCount(9999)).toBe('10k')
    expect(tokenCount(999_999)).toBe('1000k')
    expect(tokenCount(1_000_000)).toBe('1M')
  })

  it('tells whether a total is all, partly or not notional', () => {
    expect(notionalShare('0.750000', '0.250000')).toBe('partial')
    expect(notionalShare('0.750000', '0.750000')).toBe('all')
    // Mission totals are rounded to 4 decimals, chain sums to 6.
    expect(notionalShare('0.7500', '0.750012')).toBe('all')
    expect(notionalShare('0.750000', undefined)).toBe('none')
    expect(notionalShare(undefined, '0.25')).toBe('none')
  })

  it('treats zero notional as none, and a total within 1e-4 of the notional as all', () => {
    expect(notionalShare('0.750000', '0')).toBe('none')
    expect(notionalShare('0.750000', '-0.1')).toBe('none')
    expect(notionalShare('1', '0.9999')).toBe('all')
    expect(notionalShare('1', '0.9998')).toBe('partial')
  })
})

describe('costPanelCsv', () => {
  it('writes three labelled sections with the panel figures', () => {
    const rows = costPanelCsv({
      costByKnight: [{ knight: '=cmd', cost: 1.5, tasks: 2, failures: 1 }],
      dailyCosts: [{ day: '2026-01-01', date: 'Jan 1', cost: 1.5 }],
      topTasks: [{ knight: 'galahad', cost: 0.0000012, taskId: 't-1', timestamp: '2026-01-01T00:00:00Z', success: false }],
    })
    expect(rows).toEqual([
      ['By knight'],
      ['Knight', 'Cost (USD)', 'Tasks', 'Failed'],
      ['=cmd', 1.5, 2, 1],
      [],
      ['By day'],
      ['Day', 'Cost (USD)'],
      ['2026-01-01', 1.5],
      [],
      ['Top tasks'],
      ['Task', 'Knight', 'Cost (USD)', 'Time', 'Status'],
      ['t-1', 'galahad', 0.000001, '2026-01-01T00:00:00Z', 'failed'],
    ])
  })
})

describe('costPanelCsv status column', () => {
  it('marks a successful top task ok and a failed one failed', () => {
    const rows = costPanelCsv({
      costByKnight: [],
      dailyCosts: [],
      topTasks: [
        { knight: 'galahad', cost: 0.5, taskId: 't-2', timestamp: '2026-01-02T00:00:00Z', success: true },
        { knight: 'galahad', cost: 0.25, taskId: 't-3', timestamp: '2026-01-03T00:00:00Z', success: false },
      ],
    })
    expect(rows.slice(-2)).toEqual([
      ['t-2', 'galahad', 0.5, '2026-01-02T00:00:00Z', 'ok'],
      ['t-3', 'galahad', 0.25, '2026-01-03T00:00:00Z', 'failed'],
    ])
  })
})

describe('bufferCoverage (#661)', () => {
  // Local-time fixtures: the wall clock is 12:00 on 2026-06-15.
  const now = new Date(2026, 5, 15, 12, 0).getTime()
  const at = (y: number, mo: number, d: number, h: number, mi: number) => new Date(y, mo, d, h, mi).toISOString()

  it('names the oldest event by its time when it is on the same day', () => {
    const text = bufferCoverage([{ timestamp: at(2026, 5, 15, 11, 59) }, { timestamp: at(2026, 5, 15, 9, 5) }], now)
    const since = new Date(2026, 5, 15, 9, 5).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    expect(text).toBe(`last 2 events, since ${since}`)
  })

  it('uses the oldest event even when it comes first and a newer one follows', () => {
    // The oldest event is listed first, so a loop that keeps the last timestamp would name 11:59.
    const text = bufferCoverage([{ timestamp: at(2026, 5, 15, 9, 5) }, { timestamp: at(2026, 5, 15, 11, 59) }], now)
    const since = new Date(2026, 5, 15, 9, 5).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    expect(text).toBe(`last 2 events, since ${since}`)
  })

  it('skips an event with an unreadable timestamp instead of reporting an invalid date', () => {
    const text = bufferCoverage([{ timestamp: 'not-a-date' }, { timestamp: at(2026, 5, 15, 9, 5) }], now)
    expect(text).not.toContain('Invalid')
    expect(text).toMatch(/^last 2 events, since /)
  })

  it('shows the time with two-digit hour and minute and no seconds on the same day', () => {
    const text = bufferCoverage([{ timestamp: at(2026, 5, 15, 9, 5) }], now)
    expect(text).toBe(`last 1 events, since ${new Date(2026, 5, 15, 9, 5).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`)
    expect(text).not.toMatch(/:\d{2}:\d{2}/)
  })

  it('shows the date and time when the oldest event is on an earlier day', () => {
    const text = bufferCoverage([{ timestamp: at(2026, 5, 14, 9, 5) }], now)
    expect(text).toBe(`last 1 events, since ${new Date(2026, 5, 14, 9, 5).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}`)
  })

  it('describes the buffer by count and oldest event, without naming days', () => {
    const now = Date.now()
    const events = [
      { timestamp: new Date(now - 60_000).toISOString() },
      { timestamp: new Date(now - 2 * 3600_000).toISOString() },
    ]
    const text = bufferCoverage(events, now)
    expect(text).toMatch(/^last 2 events, since /)
    expect(text).not.toMatch(/days?\b/i)
  })
  it('handles an empty buffer', () => {
    expect(bufferCoverage([])).toBe('no recent events')
  })
})
