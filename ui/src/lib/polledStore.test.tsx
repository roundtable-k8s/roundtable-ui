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
