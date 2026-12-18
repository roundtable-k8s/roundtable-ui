import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import type { ReactNode } from 'react'
import { WebSocketProvider, useWebSocket } from './useWebSocket'
import { apiGet } from '../lib/api'

vi.mock('../lib/api', () => ({ apiGet: vi.fn(() => Promise.resolve({ results: [] })) }))

class FakeWS {
  static last: FakeWS
  static all: FakeWS[] = []
  url: string
  closeCalls = 0
  onopen: (() => void) | null = null
  onclose: ((e: { code: number; reason: string }) => void) | null = null
  onerror: (() => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  readyState = 0
  sent: string[] = []
  constructor(url = '') { this.url = url; FakeWS.last = this; FakeWS.all.push(this) }
  send(d: string) { this.sent.push(d) }
  close() { this.closeCalls++ }
}

beforeEach(() => {
  FakeWS.all = []
  vi.stubGlobal('WebSocket', FakeWS)
  vi.mocked(apiGet).mockReset()
  vi.mocked(apiGet).mockResolvedValue({ results: [] })
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

const wrapper = ({ children }: { children: ReactNode }) => <WebSocketProvider>{children}</WebSocketProvider>

describe('useWebSocket topics', () => {
  it('routes running messages to topic listeners, not the event feed', async () => {
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    const seen: unknown[] = []
    let unsub!: () => void
    act(() => { unsub = result.current.subscribeTopic('running', (d) => seen.push(d)) })

    act(() => FakeWS.last.onmessage!({ data: JSON.stringify({ type: 'running', data: { op: 'remove', taskId: 't1' } }) }))
    act(() => FakeWS.last.onmessage!({ data: JSON.stringify({ type: 'task', subject: 'p.tasks.x', data: {}, timestamp: '2026-11-24T10:00:00Z' }) }))

    expect(seen).toEqual([{ op: 'remove', taskId: 't1' }])
    expect(result.current.events.map((e) => e.type)).toEqual(['task'])

    unsub()
    act(() => FakeWS.last.onmessage!({ data: JSON.stringify({ type: 'running', data: { op: 'remove', taskId: 't2' } }) }))
    expect(seen).toHaveLength(1)
  })
})

describe('useWebSocket chain topic', () => {
  it('routes chain messages to listeners with the envelope (op), not the feed', () => {
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    const seen: Array<[unknown, unknown]> = []
    act(() => { result.current.subscribeTopic('chain', (d, msg) => seen.push([d, msg.op])) })
    act(() => FakeWS.last.onmessage!({ data: JSON.stringify({ type: 'chain', subject: 'chains.pr', op: 'delete', data: { name: 'pr' }, timestamp: '2026-11-24T10:00:00Z' }) }))
    expect(seen).toEqual([[{ name: 'pr' }, 'delete']])
    expect(result.current.events).toHaveLength(0)
  })
})

describe('useWebSocket cards topic', () => {
  it('routes card changes to listeners, not the feed', () => {
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    const seen: Array<[unknown, unknown]> = []
    act(() => { result.current.subscribeTopic('cards', (d, msg) => seen.push([d, msg.op])) })
    const data = { table: 'personal', knight: 'galahad', deleted: true }
    act(() => FakeWS.last.onmessage!({ data: JSON.stringify({ type: 'cards', subject: 'cards.personal.galahad', op: 'delete', table: 'personal', data, timestamp: '2026-11-24T10:00:00Z' }) }))
    expect(seen).toEqual([[data, 'delete']])
    expect(result.current.events).toHaveLength(0)
  })
})

describe('useWebSocket activity', () => {
  it('routes activity messages to listeners and sends commands only when open', () => {
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    const seen: unknown[] = []
    act(() => { result.current.subscribeTopic('activity', (d) => seen.push(d)) })

    expect(result.current.send({ subscribe: 'activity', taskId: 't1' })).toBe(false)
    FakeWS.last.readyState = 1
    expect(result.current.send({ subscribe: 'activity', taskId: 't1' })).toBe(true)
    expect(FakeWS.last.sent).toEqual([JSON.stringify({ subscribe: 'activity', taskId: 't1' })])

    act(() => FakeWS.last.onmessage!({ data: JSON.stringify({ type: 'activity', subject: 'activity', data: { op: 'unsubscribed', taskId: 't1' }, timestamp: '2026-11-24T10:00:00Z' }) }))
    expect(seen).toEqual([{ op: 'unsubscribed', taskId: 't1' }])
    expect(result.current.events).toHaveLength(0)
  })
})

describe('useWebSocket reconnect backfill', () => {
  it('refetches history once per reconnect and deduplicates events', async () => {
    const { apiGet } = await import('../lib/api')
    const get = vi.mocked(apiGet)
    get.mockReset()
    const row = (ts: string, subject: string) => ({ type: 'result', subject, data: {}, timestamp: ts })
    get.mockResolvedValueOnce({ results: [row('2026-11-24T10:00:00Z', 'p.results.a')] })
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    await act(async () => {})
    expect(get).toHaveBeenCalledTimes(1)

    // First open does not refetch.
    act(() => FakeWS.last.onopen!())
    expect(get).toHaveBeenCalledTimes(1)

    // Socket drops, then reconnects after the backoff.
    vi.useFakeTimers()
    act(() => FakeWS.last.onclose!({ code: 1006, reason: '' }))
    act(() => { vi.advanceTimersByTime(60_000) })
    vi.useRealTimers()

    get.mockResolvedValueOnce({
      results: [row('2026-11-24T10:05:00Z', 'p.results.b'), row('2026-11-24T10:00:00Z', 'p.results.a')],
    })
    await act(async () => { FakeWS.last.onopen!() })
    expect(get).toHaveBeenCalledTimes(2)
    expect(result.current.events.map((e) => e.subject)).toEqual(['p.results.b', 'p.results.a'])
  })
})

const flush = () => act(async () => {})
const ev = (subject: string, timestamp: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ type: 'task', subject, data: {}, timestamp, ...extra })
const push = (raw: string) => act(() => FakeWS.last.onmessage!({ data: raw }))
const live = (i: number) => push(ev(`s${i}`, `t${i}`))

describe('useWebSocket outside a provider', () => {
  it('throws a helpful error', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => renderHook(() => useWebSocket())).toThrow('useWebSocket must be used within a WebSocketProvider')
    spy.mockRestore()
  })
})

describe('useWebSocket connection', () => {
  it('uses ws: on http and wss: on https, with the host and /api/ws', () => {
    vi.stubGlobal('location', { protocol: 'http:', host: 'a.test:8080' })
    renderHook(() => useWebSocket(), { wrapper })
    expect(FakeWS.last.url).toBe('ws://a.test:8080/api/ws')
    vi.stubGlobal('location', { protocol: 'https:', host: 'b.test' })
    renderHook(() => useWebSocket(), { wrapper })
    expect(FakeWS.last.url).toBe('wss://b.test/api/ws')
  })

  it('starts disconnected and flips connected/error on open, error and close', () => {
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    expect(result.current.connected).toBe(false)
    expect(result.current.error).toBeNull()
    expect(result.current.historyError).toBeNull()
    act(() => FakeWS.last.onerror!())
    expect(result.current.error).toBe('WebSocket connection error')
    act(() => FakeWS.last.onopen!())
    expect(result.current.connected).toBe(true)
    expect(result.current.error).toBeNull()
    act(() => FakeWS.last.onclose!({ code: 1011, reason: 'shutting down' }))
    expect(result.current.connected).toBe(false)
    expect(result.current.error).toBe('shutting down')
  })

  it('explains an unreachable feed on 1006 and names other codes', () => {
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    act(() => FakeWS.last.onclose!({ code: 1006, reason: '' }))
    expect(result.current.error).toBe('live feed unreachable (backend may be starting or NATS is down)')
    act(() => FakeWS.last.onclose!({ code: 1001, reason: '' }))
    expect(result.current.error).toBe('closed (code 1001)')
    // an explicit reason wins even on 1006
    act(() => FakeWS.last.onclose!({ code: 1006, reason: 'nats down' }))
    expect(result.current.error).toBe('nats down')
  })
})

describe('useWebSocket reconnect timing', () => {
  const closeAndExpectDelay = (delay: number) => {
    const before = FakeWS.all.length
    act(() => FakeWS.last.onclose!({ code: 1006, reason: '' }))
    act(() => { vi.advanceTimersByTime(delay - 1) })
    expect(FakeWS.all).toHaveLength(before)
    act(() => { vi.advanceTimersByTime(1) })
    expect(FakeWS.all).toHaveLength(before + 1)
  }

  it('doubles the delay up to 30s, then resets after a successful open', () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0.5) // jitter factor exactly 1
    renderHook(() => useWebSocket(), { wrapper })
    for (const d of [3000, 6000, 12000, 24000, 30000, 30000]) closeAndExpectDelay(d)
    act(() => FakeWS.last.onopen!())
    closeAndExpectDelay(3000)
    expect(FakeWS.all).toHaveLength(8)
  })

  it('applies -25% jitter at the low end and +25% at the high end', () => {
    vi.useFakeTimers()
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0)
    renderHook(() => useWebSocket(), { wrapper })
    closeAndExpectDelay(2250)
    act(() => FakeWS.last.onopen!())
    rnd.mockReturnValue(1)
    closeAndExpectDelay(3750)
    expect(FakeWS.all).toHaveLength(3)
  })

  it('closes the previous socket, without its close handler, when reconnecting', () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    renderHook(() => useWebSocket(), { wrapper })
    const first = FakeWS.last
    closeAndExpectDelay(3000)
    expect(first.closeCalls).toBe(1)
    expect(first.onclose).toBeNull()
    expect(FakeWS.last).not.toBe(first)
  })

  it('does not reconnect a socket that closes after unmount', () => {
    vi.useFakeTimers()
    const { unmount } = renderHook(() => useWebSocket(), { wrapper })
    const onclose = FakeWS.last.onclose!
    unmount()
    onclose({ code: 1006, reason: '' })
    act(() => { vi.advanceTimersByTime(60_000) })
    expect(FakeWS.all).toHaveLength(1)
  })
})

describe('useWebSocket unmount', () => {
  it('closes the socket without its close handler and cancels a pending reconnect', () => {
    vi.useFakeTimers()
    const { unmount } = renderHook(() => useWebSocket(), { wrapper })
    const ws = FakeWS.last
    unmount()
    expect(ws.closeCalls).toBe(1)
    expect(ws.onclose).toBeNull()

    FakeWS.all = []
    const second = renderHook(() => useWebSocket(), { wrapper })
    act(() => FakeWS.last.onclose!({ code: 1006, reason: '' }))
    second.unmount()
    act(() => { vi.advanceTimersByTime(60_000) })
    expect(FakeWS.all).toHaveLength(1)
  })

  it('ignores open and messages that arrive after unmount', async () => {
    const { unmount, result } = renderHook(() => useWebSocket(), { wrapper })
    const seen: unknown[] = []
    act(() => { result.current.subscribeTopic('running', (d) => seen.push(d)) })
    const ws = FakeWS.last
    await flush()
    unmount()
    ws.onopen!()
    ws.onopen!() // a second open would backfill history if the guard were missing
    expect(vi.mocked(apiGet)).toHaveBeenCalledTimes(1)
    ws.onmessage!({ data: JSON.stringify({ type: 'running', data: 1 }) })
    expect(seen).toEqual([])
  })
})

describe('useWebSocket live feed', () => {
  it('marks events live, newest first, and drops duplicates', () => {
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    live(1)
    live(2)
    live(1)
    expect(result.current.events.map((e) => e.subject)).toEqual(['s2', 's1'])
    expect(result.current.events.every((e) => e.live === true)).toBe(true)
  })

  it('ignores unparseable payloads and keeps handling later ones', () => {
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    push('not json')
    expect(result.current.events).toHaveLength(0)
    live(1)
    expect(result.current.events.map((e) => e.subject)).toEqual(['s1'])
  })

  it('treats a non-string or unknown type as a feed event, not a topic', () => {
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    const seen: unknown[] = []
    act(() => { result.current.subscribeTopic('running', (d) => seen.push(d)) })
    push(JSON.stringify({ type: 5, subject: 'n', timestamp: 'x' }))
    push(JSON.stringify({ type: 'other', subject: 'o', timestamp: 'y' }))
    expect(result.current.events.map((e) => e.subject)).toEqual(['o', 'n'])
    expect(seen).toEqual([])
  })

  it('delivers one topic to every listener and unsubscribes only the one', () => {
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    const a: unknown[] = []
    const b: unknown[] = []
    let unsubA!: () => void
    act(() => {
      unsubA = result.current.subscribeTopic('running', (d) => a.push(d))
      result.current.subscribeTopic('running', (d) => b.push(d))
    })
    push(JSON.stringify({ type: 'running', data: 1 }))
    unsubA()
    push(JSON.stringify({ type: 'running', data: 2 }))
    expect(a).toEqual([1])
    expect(b).toEqual([1, 2])
  })

  it('drops messages of a topic nobody listens to', () => {
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    push(JSON.stringify({ type: 'activity', data: {} }))
    expect(result.current.events).toHaveLength(0)
  })

  it('caps the feed at 200 events', () => {
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    for (let i = 1; i <= 201; i++) live(i)
    expect(result.current.events).toHaveLength(200)
    expect(result.current.events[0].subject).toBe('s201')
    expect(result.current.events[199].subject).toBe('s2')
  })

  it('keeps remembering the last 200 keys once the seen set passes 400', () => {
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    for (let i = 1; i <= 400; i++) live(i)
    live(1) // still remembered at exactly 400
    expect(result.current.events[0].subject).toBe('s400')
    live(401) // 401 > 400: trims to the newest 200 (202..401)
    live(250) // inside the kept window: duplicate
    expect(result.current.events[0].subject).toBe('s401')
    live(401)
    expect(result.current.events[0].subject).toBe('s401')
    expect(result.current.events.filter((e) => e.subject === 's401')).toHaveLength(1)
    live(1) // forgotten: accepted again
    expect(result.current.events[0].subject).toBe('s1')
  })

  it('clearEvents empties the feed and forgets seen keys', () => {
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    live(1)
    act(() => result.current.clearEvents())
    expect(result.current.events).toEqual([])
    live(1)
    expect(result.current.events.map((e) => e.subject)).toEqual(['s1'])
  })
})

describe('useWebSocket history', () => {
  const row = (i: number, extra: Record<string, unknown> = {}) => ({ type: 'task', subject: `h${i}`, data: { i }, timestamp: `2026-11-24T10:${String(i % 60).padStart(2, '0')}:00Z`, ...extra })

  it('maps rows, oldest-last, with defaults and an optional table', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-01T00:00:00Z'))
    vi.mocked(apiGet).mockResolvedValue({
      results: [
        row(1, { table: 'personal' }),
        { data: 'x' }, // no type/subject/timestamp/table
        row(2),
      ],
    })
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    await flush()
    expect(vi.mocked(apiGet)).toHaveBeenCalledWith('/api/tasks')
    const evs = result.current.events
    // API order is oldest first; the feed is newest first (reversed), then sorted by time
    expect(evs.map((e) => e.subject)).toEqual(['', 'h2', 'h1'])
    expect(evs[0]).toEqual({ type: 'result', subject: '', data: 'x', timestamp: '2026-12-01T00:00:00.000Z' })
    expect('table' in evs[0]).toBe(false)
    expect('table' in evs[1]).toBe(false)
    expect(evs[2].table).toBe('personal')
    expect(evs[2].type).toBe('task')
    expect(evs[2].live).toBeUndefined()
  })

  it('keeps at most the newest 200 rows', async () => {
    const results = Array.from({ length: 250 }, (_, i) => ({ type: 'result', subject: `h${i}`, data: {}, timestamp: new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString() }))
    vi.mocked(apiGet).mockResolvedValue({ results })
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    await flush()
    expect(result.current.events).toHaveLength(200)
    expect(result.current.events[0].subject).toBe('h249')
  })

  it('treats a missing results field as empty', async () => {
    vi.mocked(apiGet).mockResolvedValue({})
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    await flush()
    expect(result.current.events).toEqual([])
    expect(result.current.historyError).toBeNull()
  })

  it('merges below live events by time, caps at 200, and dedups seen keys', async () => {
    let resolve!: (v: unknown) => void
    vi.mocked(apiGet).mockReturnValue(new Promise((r) => { resolve = r }) as never)
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    push(ev('live-old', '2026-11-24T09:00:00Z'))
    push(ev('live-bad', 'garbage'))
    const results = Array.from({ length: 200 }, (_, i) => ({ type: 'result', subject: `h${i}`, data: {}, timestamp: new Date(Date.UTC(2026, 10, 24, 10, 0, i)).toISOString() }))
    results.push({ type: 'task', subject: 'live-old', data: {}, timestamp: '2026-11-24T09:00:00Z' }) // duplicate of live
    await act(async () => { resolve({ results }) })
    const evs = result.current.events
    expect(evs).toHaveLength(200)
    expect(evs[0].subject).toBe('h199') // newest history first, ahead of the older live event
    expect(evs.filter((e) => e.subject === 'live-old').length).toBeLessThanOrEqual(1)
  })

  it('leaves live events in arrival order when the history is empty', async () => {
    let resolve!: (v: unknown) => void
    vi.mocked(apiGet).mockReturnValue(new Promise((r) => { resolve = r }) as never)
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    push(ev('first', '2026-11-24T09:00:00Z'))
    push(ev('second', '2026-11-24T10:00:00Z'))
    push(ev('third', 'garbage'))
    const before = result.current.events.map((e) => e.subject)
    expect(before).toEqual(['third', 'second', 'first'])
    await act(async () => { resolve({ results: [] }) })
    expect(result.current.events.map((e) => e.subject)).toEqual(before)
  })

  it('orders a live event among history by timestamp and puts unparseable ones last', async () => {
    let resolve!: (v: unknown) => void
    vi.mocked(apiGet).mockReturnValue(new Promise((r) => { resolve = r }) as never)
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    push(ev('live-old', '2026-11-24T09:00:00Z'))
    push(ev('live-bad', 'garbage'))
    await act(async () => {
      resolve({ results: [
        { type: 'result', subject: 'h-old', data: {}, timestamp: '2026-11-24T10:00:00Z' },
        { type: 'result', subject: 'h-new', data: {}, timestamp: '2026-11-24T11:00:00Z' },
      ] })
    })
    expect(result.current.events.map((e) => e.subject)).toEqual(['h-new', 'h-old', 'live-old', 'live-bad'])
  })

  it('marks history keys as seen so the same event over the socket is dropped', async () => {
    vi.mocked(apiGet).mockResolvedValue({ results: [{ type: 'result', subject: 'p.r', data: {}, timestamp: 'T1' }] })
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    await flush()
    push(ev('p.r', 'T1'))
    expect(result.current.events).toHaveLength(1)
    expect(result.current.events[0].live).toBeUndefined()
  })

  it('reports a history failure, then clears it on the next success', async () => {
    vi.mocked(apiGet).mockRejectedValueOnce(new Error('boom'))
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    await flush()
    expect(result.current.historyError).toBe('boom')
    act(() => FakeWS.last.onopen!()) // first open: no refetch
    act(() => FakeWS.last.onopen!()) // reconnect: refetch succeeds
    await flush()
    expect(result.current.historyError).toBeNull()
  })

  it('uses a generic message for a non-Error rejection', async () => {
    vi.mocked(apiGet).mockRejectedValueOnce('nope')
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    await flush()
    expect(result.current.historyError).toBe('request failed')
  })

  it('does not open a second connection or refetch on rerender', async () => {
    const { rerender } = renderHook(() => useWebSocket(), { wrapper })
    await flush()
    rerender()
    expect(FakeWS.all).toHaveLength(1)
    expect(vi.mocked(apiGet)).toHaveBeenCalledTimes(1)
  })
})

describe('useWebSocket send', () => {
  it('reports false when the socket is not open', () => {
    const { result } = renderHook(() => useWebSocket(), { wrapper })
    FakeWS.last.readyState = 3
    expect(result.current.send({ a: 1 })).toBe(false)
    expect(FakeWS.last.sent).toEqual([])
  })
})
