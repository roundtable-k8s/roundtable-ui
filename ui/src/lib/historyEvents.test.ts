import { describe, it, expect } from 'vitest'
import {
  historyEventsUrl, resolveRange, kindsTruncated, eventHref, eventSummary, eventsInTable, mergePages, localInputToIso,
  isoToLocalInput, kindPlural, KIND_LABELS, RANGE_PRESETS, HISTORY_KINDS,
  type HistoryEvent,
} from './historyEvents'

const ev = (o: Partial<HistoryEvent>): HistoryEvent => ({ kind: 'task', id: 't1', time: '2026-12-01T10:00:00Z', ...o })

describe('historyEventsUrl', () => {
  it('omits default kinds and empty filters', () => {
    expect(historyEventsUrl({ since: 'S', kinds: ['run', 'task', 'dead-letter'] })).toBe('/api/history/events?since=S')
  })
  it('sends narrowed kinds, filters and cursor', () => {
    const u = historyEventsUrl({ since: 'S', until: 'U', kinds: ['run', 'task'], knight: 'lancelot', chain: 'c', outcome: 'failed', cursor: 'abc', limit: 50 })
    const p = new URL(u, 'http://x').searchParams
    expect(p.get('kinds')).toBe('run,task')
    expect([p.get('until'), p.get('knight'), p.get('chain'), p.get('outcome'), p.get('cursor'), p.get('limit')]).toEqual(['U', 'lancelot', 'c', 'failed', 'abc', '50'])
  })
})

describe('resolveRange', () => {
  const now = Date.parse('2026-12-02T00:00:00Z')
  it('preset ends now', () => {
    expect(resolveRange('6h', '', '', now)).toEqual({ since: '2026-12-01T18:00:00.000Z' })
  })
  it('custom needs from, and to after from', () => {
    expect(resolveRange('custom', '', '', now)).toBeNull()
    expect(resolveRange('custom', '2026-12-01T10:00', '2026-12-01T09:00', now)).toBeNull()
    const r = resolveRange('custom', '2026-12-01T01:00', '2026-12-01T06:00', now)
    expect(r?.since).toBe(localInputToIso('2026-12-01T01:00'))
    expect(r?.until).toBe(localInputToIso('2026-12-01T06:00'))
  })
})

describe('kindsTruncated', () => {
  const oldest = { run: '2026-12-01T00:00:00Z', task: '2026-11-25T00:00:00Z', 'dead-letter': '2026-11-01T00:00:00Z' }
  it('lists the kinds the range reaches past', () => {
    expect(kindsTruncated('2026-11-20T00:00:00Z', oldest, ['run', 'task', 'dead-letter']).map((k) => k.kind)).toEqual(['run', 'task'])
  })
  it('ignores unselected kinds and ranges inside retention', () => {
    expect(kindsTruncated('2026-12-01T12:00:00Z', oldest, ['run'])).toEqual([])
    expect(kindsTruncated('2026-11-20T00:00:00Z', oldest, ['dead-letter'])).toEqual([])
  })
})

describe('rows', () => {
  it('links to existing detail views', () => {
    expect(eventHref(ev({ kind: 'run', id: 'ns/r', chain: 'a b' }))).toBe('/chains?chain=a%20b')
    expect(eventHref(ev({ kind: 'run', id: 'ns/r' }))).toBeNull()
    expect(eventHref(ev({ kind: 'task', id: 'x/y' }))).toBe('/live?task=x%2Fy')
    expect(eventHref(ev({ kind: 'dead-letter' }))).toBe('/failed')
  })
  it('summarises from the record', () => {
    expect(eventSummary(ev({ record: { task: { task: 'do it' } } }))).toBe('do it')
    expect(eventSummary(ev({ record: { task: 'plain' } }))).toBe('plain')
    expect(eventSummary(ev({ kind: 'dead-letter', record: { error: 'boom' } }))).toBe('boom')
    expect(eventSummary(ev({}))).toBe('')
  })
  it('narrows to a table, keeping runs', () => {
    const rows = [ev({ id: 'a', record: { table: 't1' } }), ev({ id: 'b', record: { table: 't2' } }), ev({ kind: 'run', id: 'r' })]
    expect(eventsInTable(rows, 't1').map((e) => e.id)).toEqual(['a', 'r'])
    expect(eventsInTable(rows, '')).toHaveLength(3)
  })
  it('merges pages without repeats', () => {
    const a = ev({ id: 'a' })
    expect(mergePages([a], [a, ev({ id: 'b' })]).map((e) => e.id)).toEqual(['a', 'b'])
  })
})

describe('labels and presets', () => {
  it('names each kind', () => {
    expect(KIND_LABELS).toEqual({ run: 'Run', task: 'Task', 'dead-letter': 'Dead letter' })
    expect(HISTORY_KINDS.map(kindPlural)).toEqual(['runs', 'tasks', 'dead letters'])
  })
  it('lists the range presets with their labels', () => {
    expect(RANGE_PRESETS.map((p) => [p.key, p.label, p.seconds])).toEqual([
      ['1h', '1 hour', 3600],
      ['6h', '6 hours', 21600],
      ['24h', '24 hours', 86400],
      ['7d', '7 days', 604800],
      ['30d', '30 days', 2592000],
    ])
  })
})

describe('range presets from now', () => {
  const now = Date.parse('2026-12-02T00:00:00Z')
  it('reaches back the preset length for every preset', () => {
    for (const p of RANGE_PRESETS) {
      expect(resolveRange(p.key, '', '', now)).toEqual({ since: new Date(now - p.seconds * 1000).toISOString() })
    }
  })
  it('falls back to 24 hours for an unknown key', () => {
    expect(resolveRange('nope', '', '', now)).toEqual({ since: '2026-12-01T00:00:00.000Z' })
  })
  it('rejects a custom range whose end equals its start', () => {
    expect(resolveRange('custom', '2026-12-01T10:00', '2026-12-01T10:00', now)).toBeNull()
  })
})

describe('datetime-local conversion', () => {
  it('formats an ISO time in local minutes, zero-padded', () => {
    expect(isoToLocalInput(new Date(2026, 0, 2, 3, 4, 56).getTime())).toBe('2026-01-02T03:04')
    expect(isoToLocalInput(new Date(2026, 11, 31, 23, 59).getTime())).toBe('2026-12-31T23:59')
  })
  it('round-trips with localInputToIso', () => {
    expect(localInputToIso(isoToLocalInput(new Date(2026, 5, 9, 8, 7).getTime()))).toBe(new Date(2026, 5, 9, 8, 7).toISOString())
  })
  it('gives null for an empty or invalid input', () => {
    expect(localInputToIso('')).toBeNull()
    expect(localInputToIso('not a date')).toBeNull()
  })
})

describe('edge cases', () => {
  it('omits kinds when none are selected', () => {
    expect(historyEventsUrl({ since: 'S', kinds: [] })).toBe('/api/history/events?since=S')
  })
  it('treats a custom range ending exactly at its start as incomplete', () => {
    expect(resolveRange('custom', '2026-12-01T10:00', '2026-12-01T10:00', 0)).toBeNull()
  })
  it('does not flag a kind whose oldest time equals the range start', () => {
    const oldest = { run: '2026-12-01T00:00:00.000Z' }
    expect(kindsTruncated('2026-12-01T00:00:00.000Z', oldest, ['run'])).toEqual([])
    expect(kindsTruncated('2026-11-30T23:59:59.000Z', oldest, ['run']).map((k) => k.kind)).toEqual(['run'])
  })
  it('handles a response without an oldest map', () => {
    expect(kindsTruncated('2026-11-20T00:00:00Z', undefined, ['run', 'task', 'dead-letter'])).toEqual([])
  })
  it('summarises a dead letter by its reason, and empty when it has none', () => {
    expect(eventSummary(ev({ kind: 'dead-letter', record: { reason: 'nope' } }))).toBe('nope')
    expect(eventSummary(ev({ kind: 'dead-letter', record: {} }))).toBe('')
  })
  it('summarises a task with no task text as empty', () => {
    expect(eventSummary(ev({ record: {} }))).toBe('')
    expect(eventSummary(ev({ record: { task: {} } }))).toBe('')
  })
  it('treats a row without a record as table none', () => {
    const rows = [ev({ id: 'n' }), ev({ id: 'a', record: { table: 't1' } })]
    expect(eventsInTable(rows, 'none').map((e) => e.id)).toEqual(['n'])
    expect(eventsInTable(rows, 't1').map((e) => e.id)).toEqual(['a'])
  })
})
