import { describe, it, expect } from 'vitest'
import {
  historyEventsUrl, resolveRange, kindsTruncated, eventHref, eventSummary, eventsInTable, mergePages, localInputToIso,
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
    expect(eventHref(ev({ kind: 'task', id: 'x/y' }))).toBe('/running?task=x%2Fy')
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
