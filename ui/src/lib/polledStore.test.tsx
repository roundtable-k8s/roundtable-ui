import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { usePolledFetch } from '../hooks/usePolledFetch'
import { useHealth } from '../hooks/useHealth'
import { useOpenDeadLetters } from '../hooks/useOpenDeadLetters'
import { fetchFresh, GRACE_MS } from './polledStore'
import { apiGet, apiGetText, apiGetWithTotal } from './api'

vi.mock('./api', () => ({ apiGet: vi.fn(), apiGetWithTotal: vi.fn(), apiGetText: vi.fn() }))
const mockGet = vi.mocked(apiGet)
const calls = (url: string) => mockGet.mock.calls.filter((c) => c[0] === url).length
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

beforeEach(() => { vi.useFakeTimers(); mockGet.mockReset(); mockGet.mockResolvedValue(['a']) })
afterEach(() => { vi.useRealTimers() })

describe('polledStore', () => {
  it('reads the body as text when asked to, apart from a JSON read of the same url', async () => {
    vi.mocked(apiGetText).mockResolvedValue('# markdown')
    mockGet.mockResolvedValue({ json: true })
    const text = renderHook(() => usePolledFetch<unknown>('/api/both', 0, null, { text: true }))
    const json = renderHook(() => usePolledFetch<unknown>('/api/both', 0, null))
    await tick(0)
    expect(text.result.current.data).toBe('# markdown')
    expect(json.result.current.data).toEqual({ json: true })
    expect(vi.mocked(apiGetText)).toHaveBeenCalledWith('/api/both', expect.anything())
  })

  it('two hooks on one url cause one request per interval and share the data', async () => {
    const a = renderHook(() => usePolledFetch<string[]>('/api/x', 1000, []))
    const b = renderHook(() => usePolledFetch<string[]>('/api/x', 1000, []))
    await tick(0)
    expect(calls('/api/x')).toBe(1)
    expect(a.result.current.data).toEqual(['a'])
    expect(b.result.current.data).toEqual(['a'])
    await tick(1000)
    expect(calls('/api/x')).toBe(2)
    await tick(1000)
    expect(calls('/api/x')).toBe(3)
  })

  it('polls at the smallest interval and relaxes when that subscriber leaves', async () => {
    renderHook(() => usePolledFetch('/api/x', 4000, []))
    const fast = renderHook(() => usePolledFetch('/api/x', 1000, []))
    await tick(0)
    await tick(2000)
    expect(calls('/api/x')).toBe(3)
    fast.unmount()
    mockGet.mockClear()
    await tick(8000)
    expect(calls('/api/x')).toBe(2)
  })

  it('stops polling when the last subscriber unsubscribes', async () => {
    const a = renderHook(() => usePolledFetch('/api/x', 1000, []))
    const b = renderHook(() => usePolledFetch('/api/x', 1000, []))
    await tick(0)
    a.unmount()
    await tick(1000)
    expect(calls('/api/x')).toBe(2)
    b.unmount()
    await tick(5000)
    expect(calls('/api/x')).toBe(2)
  })

  it('keeps different urls separate', async () => {
    mockGet.mockImplementation((u: string) => Promise.resolve([u]))
    const a = renderHook(() => usePolledFetch<string[]>('/api/a', 1000, []))
    const b = renderHook(() => usePolledFetch<string[]>('/api/b', 1000, []))
    await tick(0)
    expect(a.result.current.data).toEqual(['/api/a'])
    expect(b.result.current.data).toEqual(['/api/b'])
    expect(mockGet).toHaveBeenCalledTimes(2)
  })

  it('refresh() from one subscriber updates all of them with one request', async () => {
    const a = renderHook(() => usePolledFetch<string[]>('/api/x', 60000, []))
    const b = renderHook(() => usePolledFetch<string[]>('/api/x', 60000, []))
    await tick(0)
    mockGet.mockResolvedValue(['b'])
    await act(async () => { await a.result.current.refresh() })
    expect(calls('/api/x')).toBe(2)
    expect(b.result.current.data).toEqual(['b'])
  })

  it('drops the entry 30 s after the last unsubscribe, keeps it before', async () => {
    const a = renderHook(() => usePolledFetch<string[]>('/api/x', 0, []))
    await tick(0)
    a.unmount()
    await tick(GRACE_MS - 1000)
    expect(await fetchFresh('/api/x', 60_000)).toEqual(['a'])
    expect(calls('/api/x')).toBe(1)
    await tick(GRACE_MS + 1)
    await fetchFresh('/api/x', 60_000)
    expect(calls('/api/x')).toBe(2)
  })

  it('fetchFresh reuses a fresh entry and refetches a stale one', async () => {
    await fetchFresh('/api/x', 30_000)
    await fetchFresh('/api/x', 30_000)
    expect(calls('/api/x')).toBe(1)
    vi.setSystemTime(Date.now() + 31_000)
    await fetchFresh('/api/x', 30_000)
    expect(calls('/api/x')).toBe(2)
  })

  it('Dashboard-style: health and dead letters are requested once for two consumers', async () => {
    mockGet.mockImplementation((u: string) => Promise.resolve(u.startsWith('/api/health') ? { status: 'ok' } : { deadLetters: [] }))
    renderHook(() => { useHealth(); useOpenDeadLetters('') })
    const glance = renderHook(() => ({ h: useHealth(60000), d: useOpenDeadLetters('', 60000) }))
    await tick(0)
    expect(calls('/api/health')).toBe(1)
    expect(calls('/api/dead-letters?state=open')).toBe(1)
    expect(glance.result.current.h?.status).toBe('ok')
    await tick(60000)
    expect(calls('/api/health')).toBe(2)
    expect(calls('/api/dead-letters?state=open')).toBe(2)
  })

  it('refresh() does not reuse a request that started before it', async () => {
    let resolveOld!: (v: string[]) => void
    mockGet.mockReturnValueOnce(new Promise((r) => { resolveOld = r }))
    const a = renderHook(() => usePolledFetch<string[]>('/api/x', 60000, []))
    expect(calls('/api/x')).toBe(1)
    mockGet.mockResolvedValue(['new'])
    let done = false
    const p = a.result.current.refresh().then(() => { done = true })
    await tick(0)
    expect(done).toBe(false)
    await act(async () => { resolveOld(['old']); await p })
    expect(calls('/api/x')).toBe(2)
    expect(a.result.current.data).toEqual(['new'])
  })

  it('a one-shot request survives the tab hiding', async () => {
    let resolve!: (v: string[]) => void
    mockGet.mockReturnValueOnce(new Promise((r) => { resolve = r }))
    const a = renderHook(() => usePolledFetch<string[]>('/api/x', 0, []))
    const signal = (mockGet.mock.calls[0][1] as { signal: AbortSignal }).signal
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(signal.aborted).toBe(false)
    await act(async () => { resolve(['late']); await vi.advanceTimersByTimeAsync(0) })
    expect(a.result.current.data).toEqual(['late'])
    expect(a.result.current.loading).toBe(false)
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
  })
})

describe('polledStore back-off (#628)', () => {
  it('spaces polls at 2x then 4x after 503s, honours Retry-After, and resets on success', async () => {
    mockGet.mockRejectedValue(Object.assign(new Error('down'), { status: 503 }))
    renderHook(() => usePolledFetch('/api/b', 1000, []))
    await tick(0)
    expect(calls('/api/b')).toBe(1)
    await tick(1999)
    expect(calls('/api/b')).toBe(1)
    await tick(1)
    expect(calls('/api/b')).toBe(2)
    await tick(3999)
    expect(calls('/api/b')).toBe(2)
    await tick(1)
    expect(calls('/api/b')).toBe(3)
    mockGet.mockRejectedValue(Object.assign(new Error('slow'), { status: 429, retryAfterMs: 30_000 }))
    await tick(5000) // capped at 5x
    expect(calls('/api/b')).toBe(4)
    await tick(29_999)
    expect(calls('/api/b')).toBe(4)
    mockGet.mockResolvedValue(['ok'])
    await tick(1)
    expect(calls('/api/b')).toBe(5)
    await tick(1000) // back to the plain interval
    expect(calls('/api/b')).toBe(6)
  })
})

describe('polledStore fetch options', () => {
  it('withTotal reads the total and keeps a separate entry from the plain url', async () => {
    vi.mocked(apiGetWithTotal).mockResolvedValue({ items: [1, 2], total: 9 })
    mockGet.mockResolvedValue([1, 2])
    const withTotal = renderHook(() => usePolledFetch<{ items: number[]; total: number | null } | null>('/api/list-opts', 0, null, { withTotal: true }))
    const plain = renderHook(() => usePolledFetch<number[] | null>('/api/list-opts', 0, null))
    await vi.waitFor(() => expect(withTotal.result.current.data).toEqual({ items: [1, 2], total: 9 }))
    await vi.waitFor(() => expect(plain.result.current.data).toEqual([1, 2]))
    expect(apiGetWithTotal).toHaveBeenCalledTimes(1)
    expect(mockGet).toHaveBeenCalledWith('/api/list-opts', expect.anything())
    withTotal.unmount(); plain.unmount()
  })

  it('passes timeoutMs to the request', async () => {
    mockGet.mockResolvedValue({ ok: true })
    await fetchFresh('/api/slow-opts', 0, { timeoutMs: 8000 })
    expect(mockGet).toHaveBeenCalledWith('/api/slow-opts', expect.objectContaining({ timeoutMs: 8000 }))
  })

  it.each([
    ['5000 then 20000', [5000, 20000]],
    ['20000 then 5000', [20000, 5000]],
  ])('two callers on one url with timeoutMs %s: later requests use the larger timeout', async (label, [first, second]) => {
    const url = `/api/timeout-order/${label.replace(/\W+/g, '-')}`
    mockGet.mockResolvedValue(['a'])
    const a = renderHook(() => usePolledFetch<string[]>(url, 0, [], { timeoutMs: first }))
    const b = renderHook(() => usePolledFetch<string[]>(url, 0, [], { timeoutMs: second }))
    await tick(0)
    expect(calls(url)).toBe(1)
    // Both subscribers are in: a refresh (a request started now) uses the larger timeout, in either order.
    act(() => { a.result.current.refresh() })
    await tick(0)
    expect(calls(url)).toBe(2)
    expect(mockGet).toHaveBeenLastCalledWith(url, expect.objectContaining({ timeoutMs: 20000 }))
    a.unmount(); b.unmount()
  })

  it('a caller without a timeoutMs leaves the shared entry timeout unchanged', async () => {
    mockGet.mockResolvedValue({ ok: true })
    const a = renderHook(() => usePolledFetch<unknown>('/api/timeout-none', 0, null, { timeoutMs: 5000 }))
    const b = renderHook(() => usePolledFetch<unknown>('/api/timeout-none', 0, null))
    await tick(0)
    expect(mockGet).toHaveBeenCalledWith('/api/timeout-none', expect.objectContaining({ timeoutMs: 5000 }))
    a.unmount(); b.unmount()
  })

  it('withTotal plus text throws, naming both options', () => {
    vi.mocked(apiGetText).mockClear(); vi.mocked(apiGetWithTotal).mockClear()
    const hook = () => renderHook(() => usePolledFetch<unknown>('/api/both-opts', 0, null, { withTotal: true, text: true }))
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(hook).toThrow(/withTotal.*text/)
    quiet.mockRestore()
    expect(mockGet).not.toHaveBeenCalled()
    expect(vi.mocked(apiGetText)).not.toHaveBeenCalled()
    expect(vi.mocked(apiGetWithTotal)).not.toHaveBeenCalled()
  })
})

describe('polledStore internals', () => {
  const store = () => import('./polledStore')
  const setHidden = (v: boolean) => Object.defineProperty(document, 'hidden', { configurable: true, get: () => v })
  const deferred = <T,>() => {
    let resolve!: (v: T) => void
    let reject!: (e: unknown) => void
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
    return { promise, resolve, reject }
  }
  const signalOf = (i: number) => (mockGet.mock.calls[i][1] as { signal: AbortSignal }).signal
  const fail = (status: unknown, message = 'x') => Object.assign(new Error(message), { status })

  beforeEach(async () => { (await store()).resetPolledStore(); setHidden(false) })
  afterEach(async () => { (await store()).resetPolledStore(); setHidden(false) })

  it('keeps total, text and plain entries apart in getSnapshot', async () => {
    const s = await store()
    vi.mocked(apiGetWithTotal).mockResolvedValue({ items: [1], total: 1 })
    vi.mocked(apiGetText).mockResolvedValue('md')
    mockGet.mockResolvedValue('json')
    s.subscribe('/k', 0, () => {}, { withTotal: true })
    await tick(0)
    expect(s.getSnapshot('/k', { withTotal: true }).data).toEqual({ items: [1], total: 1 })
    expect(s.getSnapshot('/k').hasData).toBe(false)
    expect(s.getSnapshot('/k', { text: true }).hasData).toBe(false)
    s.subscribe('/k', 0, () => {}, { text: true })
    await tick(0)
    expect(s.getSnapshot('/k', { text: true }).data).toBe('md')
    expect(s.getSnapshot('/k', { withTotal: true }).data).toEqual({ items: [1], total: 1 })
    expect(s.getSnapshot('/k').hasData).toBe(false)
  })

  it('reports the numeric status of an error, and none for other errors', async () => {
    const s = await store()
    mockGet.mockRejectedValue(fail(404, 'missing'))
    s.subscribe('/e404', 0, () => {})
    await tick(0)
    expect(s.getSnapshot('/e404')).toMatchObject({ error: 'missing', errorStatus: 404, loading: false })
    mockGet.mockRejectedValue(fail('404', 'text status'))
    s.subscribe('/estr', 0, () => {})
    await tick(0)
    expect(s.getSnapshot('/estr')).toMatchObject({ error: 'text status', errorStatus: undefined })
    mockGet.mockRejectedValue(null)
    s.subscribe('/enull', 0, () => {})
    await tick(0)
    expect(s.getSnapshot('/enull')).toMatchObject({ error: 'Unknown error', errorStatus: undefined })
  })

  it('passes no timeoutMs when none was given', async () => {
    const s = await store()
    s.subscribe('/nt', 0, () => {})
    expect(mockGet.mock.calls[0][1]).not.toHaveProperty('timeoutMs')
    expect(mockGet.mock.calls[0][1]).toHaveProperty('signal')
  })

  it('ignores the result of an aborted request, success or failure', async () => {
    const s = await store()
    const ok = deferred<string[]>()
    mockGet.mockReturnValueOnce(ok.promise)
    const l1 = vi.fn()
    const un1 = s.subscribe('/ab1', 0, l1)
    un1()
    expect(signalOf(0).aborted).toBe(true)
    ok.resolve(['late'])
    await tick(0)
    expect(s.getSnapshot('/ab1').hasData).toBe(false)
    expect(l1).not.toHaveBeenCalled()

    const bad = deferred<string[]>()
    mockGet.mockReturnValueOnce(bad.promise)
    const l2 = vi.fn()
    s.subscribe('/ab2', 0, l2)()
    bad.reject(new Error('late'))
    await tick(0)
    expect(s.getSnapshot('/ab2').error).toBeNull()
    expect(l2).not.toHaveBeenCalled()
  })

  it('a non-backoff error resets the back-off of earlier failures', async () => {
    const s = await store()
    mockGet.mockRejectedValue(fail(503))
    s.subscribe('/bo', 1000, () => {})
    await tick(0)
    await tick(2000) // 2nd call, failures = 2
    expect(calls('/bo')).toBe(2)
    mockGet.mockRejectedValue(fail(404))
    await tick(4000) // 3rd call, a 404 resets
    expect(calls('/bo')).toBe(3)
    await tick(1000)
    expect(calls('/bo')).toBe(4)
  })

  it('a late result of an aborted request does not touch the request that replaced it', async () => {
    const s = await store()
    const old = deferred<string[]>()
    const fresh = deferred<string[]>()
    mockGet.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise)
    const un = s.subscribe('/rep', 1000, () => {})
    un()
    const un2 = s.subscribe('/rep', 1000, () => {})
    expect(calls('/rep')).toBe(2)
    old.resolve(['old'])
    await tick(0)
    un2()
    expect(signalOf(1).aborted).toBe(true)
  })

  it('an aborted request settling late does not re-arm the poll timer', async () => {
    const s = await store()
    const old = deferred<string[]>()
    const second = deferred<string[]>()
    mockGet.mockReturnValueOnce(old.promise).mockReturnValueOnce(second.promise).mockResolvedValue(['n'])
    s.subscribe('/rearm', 1000, () => {})()
    s.subscribe('/rearm', 1000, () => {})
    expect(calls('/rearm')).toBe(2)
    await tick(300)
    second.resolve(['s']) // arms the next poll at 300 + 1000
    await tick(300)
    old.resolve(['o']) // aborted: must leave the timer alone
    await tick(700)
    expect(calls('/rearm')).toBe(3)
  })

  it('polls at the smallest positive interval, ignoring one-shot and negative subscribers', async () => {
    const s = await store()
    s.subscribe('/min', 5000, () => {})
    s.subscribe('/min', 0, () => {})
    s.subscribe('/min', -1, () => {})
    s.subscribe('/min', 3000, () => {})
    await tick(0)
    expect(calls('/min')).toBe(1)
    await tick(2999)
    expect(calls('/min')).toBe(1)
    await tick(1)
    expect(calls('/min')).toBe(2)
  })

  it('polls at an interval when a one-shot subscriber joins after it', async () => {
    const s = await store()
    s.subscribe('/min2', 5000, () => {})
    s.subscribe('/min2', 0, () => {})
    await tick(0)
    await tick(5000)
    expect(calls('/min2')).toBe(2)
  })

  it('a second subscriber with the same interval does not restart the poll timer', async () => {
    const s = await store()
    s.subscribe('/same', 1000, () => {})
    await tick(0)
    await tick(600)
    s.subscribe('/same', 1000, () => {})
    await tick(400)
    expect(calls('/same')).toBe(2)
  })

  it('keeps the entry 30 s after the last unsubscribe, even after an earlier resubscribe', async () => {
    const s = await store()
    const un = s.subscribe('/grace', 0, () => {})
    await tick(0)
    un()
    await tick(10_000)
    const un2 = s.subscribe('/grace', 0, () => {})
    await tick(10_000)
    un2()
    await tick(GRACE_MS - 1000) // 29 s after the last unsubscribe, 39 s after the first
    expect(s.getSnapshot('/grace').hasData).toBe(true)
    await tick(1001)
    expect(s.getSnapshot('/grace').hasData).toBe(false)
  })

  it('a fetchFresh on a subscribed url does not shorten the grace period after the last unsubscribe', async () => {
    const s = await store()
    const un = s.subscribe('/gf', 0, () => {})
    await tick(0)
    await s.fetchFresh('/gf', 60_000) // schedules nothing while subscribed
    await tick(10_000)
    un()
    await tick(GRACE_MS - 1000) // 29 s after the unsubscribe, 39 s after the fetchFresh
    expect(s.getSnapshot('/gf').hasData).toBe(true)
    await tick(1001)
    expect(s.getSnapshot('/gf').hasData).toBe(false)
  })

  it('a one-shot subscriber loads while the tab is hidden, a polled one waits', async () => {
    const s = await store()
    setHidden(true)
    s.subscribe('/hid0', 0, () => {})
    s.subscribe('/hid1', 1000, () => {})
    expect(calls('/hid0')).toBe(1)
    expect(calls('/hid1')).toBe(0)
    await tick(5000)
    expect(calls('/hid1')).toBe(0)
  })

  it('stops notifying a listener after it unsubscribes', async () => {
    const s = await store()
    const a = vi.fn()
    const b = vi.fn()
    const unA = s.subscribe('/ln', 0, a)
    s.subscribe('/ln', 0, b)
    unA()
    await tick(0)
    expect(a).not.toHaveBeenCalled()
    expect(b).toHaveBeenCalled()
  })

  it('keeps the request running while another subscriber stays', async () => {
    const s = await store()
    const d = deferred<string[]>()
    mockGet.mockReturnValueOnce(d.promise)
    const unA = s.subscribe('/two', 0, () => {})
    s.subscribe('/two', 0, () => {})
    unA()
    expect(signalOf(0).aborted).toBe(false)
    d.resolve(['x'])
    await tick(0)
    expect(s.getSnapshot('/two').data).toEqual(['x'])
  })

  it('drops the entry after the grace period', async () => {
    const s = await store()
    s.subscribe('/drop', 0, () => {})()
    await tick(0)
    expect(s.getSnapshot('/drop').hasData).toBe(false) // aborted before the data came
    const un = s.subscribe('/drop2', 0, () => {})
    await tick(0)
    un()
    expect(s.getSnapshot('/drop2').hasData).toBe(true)
    await tick(GRACE_MS + 1)
    expect(s.getSnapshot('/drop2').hasData).toBe(false)
  })

  it('a fetchFresh waiter keeps the request alive when the last subscriber leaves', async () => {
    const s = await store()
    const d = deferred<string[]>()
    mockGet.mockReturnValueOnce(d.promise)
    const un = s.subscribe('/wait', 0, () => {})
    const p = s.fetchFresh<string[]>('/wait', 1000)
    un()
    expect(signalOf(0).aborted).toBe(false)
    d.resolve(['w'])
    await expect(p).resolves.toEqual(['w'])
  })

  it('after a fetchFresh ends, a later unsubscribe aborts its request', async () => {
    const s = await store()
    await s.fetchFresh('/wait2', 0)
    const d = deferred<string[]>()
    mockGet.mockReturnValueOnce(d.promise)
    const un = s.subscribe('/wait2', 0, () => {})
    un()
    expect(signalOf(1).aborted).toBe(true)
  })

  it('refresh() of an unknown url does nothing', async () => {
    const s = await store()
    await s.refresh('/unknown')
    expect(mockGet).not.toHaveBeenCalled()
  })

  it('refreshes during one running request share a single follow-up request', async () => {
    const s = await store()
    const d = deferred<string[]>()
    mockGet.mockReturnValueOnce(d.promise)
    s.subscribe('/rf', 0, () => {})
    const p1 = s.refresh('/rf')
    const p2 = s.refresh('/rf')
    d.resolve(['a'])
    await act(async () => { await Promise.all([p1, p2]) })
    expect(calls('/rf')).toBe(2)
  })

  it('fetchFresh fetches when there is no data yet and rethrows a failure with its message', async () => {
    const s = await store()
    mockGet.mockRejectedValue(new Error('boom'))
    await expect(s.fetchFresh('/ff', 60_000)).rejects.toThrow('boom')
    expect(calls('/ff')).toBe(1)
    await expect(s.fetchFresh('/ff', 60_000)).rejects.toThrow('boom')
    expect(calls('/ff')).toBe(2)
  })

  it('fetchFresh rejects with the last error even when older data exists, and refetches a stale entry', async () => {
    const s = await store()
    s.subscribe('/stale', 1000, () => {})
    await tick(0)
    mockGet.mockRejectedValue(new Error('later failure'))
    await tick(1000)
    expect(s.getSnapshot('/stale')).toMatchObject({ hasData: true, error: 'later failure' })
    await expect(s.fetchFresh('/stale', 60_000)).rejects.toThrow('later failure')
    expect(calls('/stale')).toBe(2) // the data is old data with an error: the error wins, no refetch needed
    await expect(s.fetchFresh('/stale', 0)).rejects.toThrow('later failure')
    expect(calls('/stale')).toBe(3)
  })

  it('fetchFresh does not trust data whose updatedAt is missing', async () => {
    const s = await store()
    const d = deferred<string[]>()
    mockGet.mockReturnValueOnce(d.promise)
    const p = s.fetchFresh('/nodata', 1000)
    s.resetPolledStore() // aborts the request: no data, no error
    d.resolve(['x'])
    await expect(p).rejects.toThrow('no data')
  })

  it('the tab hiding aborts a polled request, and showing it again reloads', async () => {
    const s = await store()
    const d = deferred<string[]>()
    mockGet.mockReturnValueOnce(d.promise)
    s.subscribe('/vis', 1000, () => {})
    setHidden(true)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(signalOf(0).aborted).toBe(true)
    await tick(5000)
    expect(calls('/vis')).toBe(1)
    setHidden(false)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(calls('/vis')).toBe(2)
  })

  it('the tab hiding keeps a request a fetchFresh waiter depends on', async () => {
    const s = await store()
    const d = deferred<string[]>()
    mockGet.mockReturnValueOnce(d.promise)
    s.subscribe('/visw', 1000, () => {})
    const p = s.fetchFresh<string[]>('/visw', 1000)
    setHidden(true)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(signalOf(0).aborted).toBe(false)
    d.resolve(['k'])
    await expect(p).resolves.toEqual(['k'])
  })

  it('showing the tab does not reload one-shot subscribers', async () => {
    const s = await store()
    s.subscribe('/vis0', 0, () => {})
    await tick(0)
    setHidden(true)
    document.dispatchEvent(new Event('visibilitychange'))
    setHidden(false)
    document.dispatchEvent(new Event('visibilitychange'))
    await tick(0)
    expect(calls('/vis0')).toBe(1)
  })

  it('resetPolledStore aborts requests and clears the poll and drop timers', async () => {
    const s = await store()
    const d = deferred<string[]>()
    mockGet.mockReturnValueOnce(d.promise)
    s.subscribe('/rst', 1000, () => {})
    const un = s.subscribe('/rst2', 0, () => {})
    await tick(0)
    un() // drop timer for /rst2, poll timer armed for /rst once it loads
    d.resolve(['x'])
    await tick(0)
    expect(vi.getTimerCount()).toBeGreaterThan(1)
    const hang = deferred<string[]>()
    mockGet.mockReturnValueOnce(hang.promise)
    s.subscribe('/rst3', 0, () => {})
    s.resetPolledStore()
    expect(signalOf(mockGet.mock.calls.length - 1).aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    expect(s.getSnapshot('/rst').hasData).toBe(false)
  })
})
