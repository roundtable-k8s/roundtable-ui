import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useKnightSession } from './useKnightSession'
import { apiGet, ApiError } from '../lib/api'

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api')
  return { ...actual, apiGet: vi.fn() }
})
const mockGet = vi.mocked(apiGet)

afterEach(() => { vi.clearAllMocks() })

const statsBody = { knight: 'galahad', session: null, runtime: { uptime: 1, activeTasks: 0, model: 'm' } }

describe('useKnightSession.fetchStats', () => {
  it('goes through apiGet with the session timeout and a signal', async () => {
    mockGet.mockResolvedValue(statsBody)
    const { result } = renderHook(() => useKnightSession())
    await act(() => result.current.fetchStats('galahad'))
    expect(mockGet).toHaveBeenCalledWith('/api/fleet/galahad/session?type=stats', { timeoutMs: 8000, signal: expect.any(AbortSignal) })
    expect(result.current.stats?.supported).toBe(true)
    expect(result.current.error).toBeNull()
  })

  it('treats an offline knight ({}) as supported with no data', async () => {
    mockGet.mockResolvedValue({})
    const { result } = renderHook(() => useKnightSession())
    await act(() => result.current.fetchStats('galahad'))
    expect(result.current.stats?.supported).toBe(true)
    expect(result.current.stats?.session).toBeUndefined()
    expect(result.current.error).toBeNull()
  })

  it('marks the knight unsupported on a 404', async () => {
    mockGet.mockRejectedValue(new ApiError(404, 'not found'))
    const { result } = renderHook(() => useKnightSession())
    await act(() => result.current.fetchStats('galahad'))
    expect(result.current.stats?.supported).toBe(false)
    expect(result.current.error).toBeNull()
  })

  it.each([[503, /unavailable/], [502, /unavailable/], [429, /unavailable/], [504, /in time/], [0, /in time/], [500, /Failed/]])(
    'shows an error, not "unsupported", on status %i',
    async (status, msg) => {
      mockGet.mockRejectedValue(new ApiError(status, 'x'))
      const { result } = renderHook(() => useKnightSession())
      await act(() => result.current.fetchStats('galahad'))
      expect(result.current.stats?.supported).not.toBe(false)
      expect(result.current.error).toMatch(msg)
      expect(result.current.loading).toBe(false)
    },
  )

  it('aborts the request on knight change (reset) and ignores the aborted answer', async () => {
    let signal!: AbortSignal
    mockGet.mockImplementation((_u, init) => new Promise((_res, rej) => {
      signal = init!.signal!
      signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    }))
    const { result } = renderHook(() => useKnightSession())
    let p!: Promise<void>
    act(() => { p = result.current.fetchStats('galahad') })
    act(() => result.current.reset())
    expect(signal.aborted).toBe(true)
    await act(() => p)
    expect(result.current.error).toBeNull()
    expect(result.current.stats).toBeNull()
  })

  it('aborts on unmount', async () => {
    let signal!: AbortSignal
    mockGet.mockImplementation((_u, init) => { signal = init!.signal!; return new Promise(() => {}) })
    const { result, unmount } = renderHook(() => useKnightSession())
    act(() => { void result.current.fetchStats('galahad') })
    unmount()
    expect(signal.aborted).toBe(true)
  })
})

describe('useKnightSession.fetchRecent / fetchTree', () => {
  it('shows an error on 503 and empties the list', async () => {
    mockGet.mockRejectedValue(new ApiError(503, 'down'))
    const { result } = renderHook(() => useKnightSession())
    await act(() => result.current.fetchRecent('galahad'))
    expect(result.current.recent).toEqual([])
    expect(result.current.error).toMatch(/unavailable/)
    await act(() => result.current.fetchTree('galahad'))
    expect(result.current.tree).toEqual([])
  })

  it('reads entries and nodes', async () => {
    mockGet.mockResolvedValueOnce({ entries: [{ id: 'e' }] }).mockResolvedValueOnce({ nodes: [{ id: 'n' }] })
    const { result } = renderHook(() => useKnightSession())
    await act(() => result.current.fetchRecent('galahad'))
    await act(() => result.current.fetchTree('galahad'))
    expect(result.current.recent).toHaveLength(1)
    expect(result.current.tree).toHaveLength(1)
  })
})

const abortError = () => Object.assign(new Error('aborted'), { name: 'AbortError' })

type Deferred = { promise: Promise<unknown>; resolve: (v: unknown) => void; reject: (e: unknown) => void }
function deferred(): Deferred {
  let resolve!: (v: unknown) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<unknown>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

describe('useKnightSession initial and loading state', () => {
  it('starts empty and idle', () => {
    const { result } = renderHook(() => useKnightSession())
    expect(result.current.stats).toBeNull()
    expect(result.current.recent).toEqual([])
    expect(result.current.tree).toEqual([])
    expect(result.current.loading).toBe(false)
    expect(result.current.error).toBeNull()
  })

  it('is loading while stats are in flight and idle after', async () => {
    const d = deferred()
    mockGet.mockReturnValue(d.promise as Promise<never>)
    const { result } = renderHook(() => useKnightSession())
    let p!: Promise<void>
    act(() => { p = result.current.fetchStats('galahad') })
    expect(result.current.loading).toBe(true)
    await act(async () => { d.resolve(statsBody); await p })
    expect(result.current.loading).toBe(false)
  })

  it('clears a previous error when stats are fetched again', async () => {
    mockGet.mockRejectedValueOnce(new ApiError(500, 'x'))
    const { result } = renderHook(() => useKnightSession())
    await act(() => result.current.fetchStats('galahad'))
    expect(result.current.error).not.toBeNull()
    const d = deferred()
    mockGet.mockReturnValueOnce(d.promise as Promise<never>)
    let p!: Promise<void>
    act(() => { p = result.current.fetchStats('galahad') })
    expect(result.current.error).toBeNull()
    await act(async () => { d.resolve(statsBody); await p })
  })

  it('keeps the response fields when marking supported', async () => {
    mockGet.mockResolvedValue({ knight: 'galahad', podCount: 2 })
    const { result } = renderHook(() => useKnightSession())
    await act(() => result.current.fetchStats('galahad'))
    expect(result.current.stats).toEqual({ knight: 'galahad', podCount: 2, supported: true })
  })

  it('fills an unsupported stats placeholder on 404', async () => {
    mockGet.mockRejectedValue(new ApiError(404, 'nope'))
    const { result } = renderHook(() => useKnightSession())
    await act(() => result.current.fetchStats('lancelot'))
    expect(result.current.stats).toEqual({
      knight: 'lancelot', supported: false, session: null, runtime: { uptime: 0, activeTasks: 0, model: '' },
    })
  })

  it('passes a custom timeout through', async () => {
    mockGet.mockResolvedValue(statsBody)
    const { result } = renderHook(() => useKnightSession())
    await act(() => result.current.fetchStats('galahad', 123))
    expect(mockGet).toHaveBeenCalledWith(expect.any(String), { timeoutMs: 123, signal: expect.any(AbortSignal) })
  })

  it('ignores an abort error without touching state or loading', async () => {
    mockGet.mockRejectedValue(abortError())
    const { result } = renderHook(() => useKnightSession())
    await act(() => result.current.fetchStats('galahad'))
    expect(result.current.error).toBeNull()
    expect(result.current.stats).toBeNull()
    expect(result.current.loading).toBe(false)
  })
})

describe('useKnightSession stale responses', () => {
  it('drops a superseded stats response and keeps loading until the newest ends', async () => {
    const a = deferred(), b = deferred()
    mockGet.mockReturnValueOnce(a.promise as Promise<never>).mockReturnValueOnce(b.promise as Promise<never>)
    const { result } = renderHook(() => useKnightSession())
    let pa!: Promise<void>, pb!: Promise<void>
    act(() => { pa = result.current.fetchStats('a') })
    act(() => { pb = result.current.fetchStats('b') })
    await act(async () => { a.resolve({ knight: 'a' }); await pa })
    expect(result.current.stats).toBeNull()
    expect(result.current.loading).toBe(true)
    await act(async () => { b.resolve({ knight: 'b' }); await pb })
    expect(result.current.stats?.knight).toBe('b')
    expect(result.current.loading).toBe(false)
  })

  it('drops a superseded stats failure', async () => {
    const a = deferred(), b = deferred()
    mockGet.mockReturnValueOnce(a.promise as Promise<never>).mockReturnValueOnce(b.promise as Promise<never>)
    const { result } = renderHook(() => useKnightSession())
    let pa!: Promise<void>, pb!: Promise<void>
    act(() => { pa = result.current.fetchStats('a') })
    act(() => { pb = result.current.fetchStats('b') })
    await act(async () => { a.reject(new ApiError(404, 'x')); await pa })
    expect(result.current.stats).toBeNull()
    await act(async () => { b.reject(new ApiError(500, 'x')); await pb })
    expect(result.current.error).toBe('Failed to load session data.')
  })

  it('aborts the older request of the same kind when a newer one starts', async () => {
    const signals: AbortSignal[] = []
    mockGet.mockImplementation((_u, init) => { signals.push(init!.signal!); return new Promise(() => {}) })
    const { result } = renderHook(() => useKnightSession())
    act(() => { void result.current.fetchStats('a') })
    act(() => { void result.current.fetchRecent('a') })
    act(() => { void result.current.fetchStats('a') })
    expect(signals[0].aborted).toBe(true)
    expect(signals[1].aborted).toBe(false)
    expect(signals[2].aborted).toBe(false)
  })

  it('reset aborts every in-flight kind', () => {
    const signals: AbortSignal[] = []
    mockGet.mockImplementation((_u, init) => { signals.push(init!.signal!); return new Promise(() => {}) })
    const { result } = renderHook(() => useKnightSession())
    act(() => {
      void result.current.fetchStats('a'); void result.current.fetchRecent('a'); void result.current.fetchTree('a')
    })
    act(() => result.current.reset())
    expect(signals).toHaveLength(3)
    expect(signals.every(s => s.aborted)).toBe(true)
  })

  it('unmount aborts every in-flight kind', () => {
    const signals: AbortSignal[] = []
    mockGet.mockImplementation((_u, init) => { signals.push(init!.signal!); return new Promise(() => {}) })
    const { result, unmount } = renderHook(() => useKnightSession())
    act(() => {
      void result.current.fetchStats('a'); void result.current.fetchRecent('a'); void result.current.fetchTree('a')
    })
    unmount()
    expect(signals.every(s => s.aborted)).toBe(true)
  })

  it.each([
    ['stats', (r: ReturnType<typeof useKnightSession>) => r.fetchStats('a'), (r: ReturnType<typeof useKnightSession>) => r.stats],
    ['recent', (r: ReturnType<typeof useKnightSession>) => r.fetchRecent('a'), (r: ReturnType<typeof useKnightSession>) => r.recent],
    ['tree', (r: ReturnType<typeof useKnightSession>) => r.fetchTree('a'), (r: ReturnType<typeof useKnightSession>) => r.tree],
  ])('a %s response started before reset stays ignored after a new request', async (_k, fetch, read) => {
    const a = deferred(), b = deferred()
    mockGet.mockReturnValueOnce(a.promise as Promise<never>).mockReturnValueOnce(b.promise as Promise<never>)
    const { result } = renderHook(() => useKnightSession())
    let pa!: Promise<void>, pb!: Promise<void>
    act(() => { pa = fetch(result.current) })
    act(() => result.current.reset())
    act(() => { pb = fetch(result.current) })
    await act(async () => { a.resolve({ knight: 'old', entries: [{ id: 'old' }], nodes: [{ id: 'old' }] }); await pa })
    const v = read(result.current)
    expect(v === null || (Array.isArray(v) && v.length === 0)).toBe(true)
    await act(async () => { b.resolve({}); await pb })
  })

  it('reset clears data and error', async () => {
    mockGet.mockResolvedValueOnce(statsBody).mockResolvedValueOnce({ entries: [{ id: 'e' }] })
      .mockResolvedValueOnce({ nodes: [{ id: 'n' }] })
    const { result } = renderHook(() => useKnightSession())
    await act(() => result.current.fetchStats('a'))
    await act(() => result.current.fetchRecent('a'))
    await act(() => result.current.fetchTree('a'))
    mockGet.mockRejectedValueOnce(new ApiError(500, 'x'))
    await act(() => result.current.fetchStats('a'))
    expect(result.current.error).not.toBeNull()
    act(() => result.current.reset())
    expect(result.current.stats).toBeNull()
    expect(result.current.recent).toEqual([])
    expect(result.current.tree).toEqual([])
    expect(result.current.error).toBeNull()
  })
})

describe('useKnightSession recent and tree details', () => {
  it('requests recent with the limit, encoded knight, timeout and signal', async () => {
    mockGet.mockResolvedValue({ entries: [] })
    const { result } = renderHook(() => useKnightSession())
    await act(() => result.current.fetchRecent('a b', 5, 99))
    expect(mockGet).toHaveBeenCalledWith('/api/fleet/a%20b/session?type=recent&limit=5', { timeoutMs: 99, signal: expect.any(AbortSignal) })
    await act(() => result.current.fetchRecent('a'))
    expect(mockGet).toHaveBeenLastCalledWith('/api/fleet/a/session?type=recent&limit=20', { timeoutMs: 8000, signal: expect.any(AbortSignal) })
  })

  it('requests the tree with encoded knight, timeout and signal', async () => {
    mockGet.mockResolvedValue({ nodes: [] })
    const { result } = renderHook(() => useKnightSession())
    await act(() => result.current.fetchTree('a/b', 77))
    expect(mockGet).toHaveBeenCalledWith('/api/fleet/a%2Fb/session?type=tree', { timeoutMs: 77, signal: expect.any(AbortSignal) })
    await act(() => result.current.fetchTree('a'))
    expect(mockGet).toHaveBeenLastCalledWith('/api/fleet/a/session?type=tree', { timeoutMs: 8000, signal: expect.any(AbortSignal) })
  })

  it.each([[null], [undefined], [{}]])('shows an empty list when the reply is %j', async (body) => {
    mockGet.mockResolvedValue(body as never)
    const { result } = renderHook(() => useKnightSession())
    await act(() => result.current.fetchRecent('a'))
    await act(() => result.current.fetchTree('a'))
    expect(result.current.recent).toEqual([])
    expect(result.current.tree).toEqual([])
    expect(result.current.error).toBeNull()
  })

  it('empties the lists without an error on 404 (unsupported)', async () => {
    mockGet.mockResolvedValueOnce({ entries: [{ id: 'e' }] }).mockResolvedValueOnce({ nodes: [{ id: 'n' }] })
    const { result } = renderHook(() => useKnightSession())
    await act(() => result.current.fetchRecent('a'))
    await act(() => result.current.fetchTree('a'))
    mockGet.mockRejectedValue(new ApiError(404, 'x'))
    await act(() => result.current.fetchRecent('a'))
    await act(() => result.current.fetchTree('a'))
    expect(result.current.recent).toEqual([])
    expect(result.current.tree).toEqual([])
    expect(result.current.error).toBeNull()
  })

  it('shows the error message for a failed tree and recent fetch', async () => {
    mockGet.mockRejectedValue(new ApiError(504, 'x'))
    const { result } = renderHook(() => useKnightSession())
    await act(() => result.current.fetchTree('a'))
    expect(result.current.error).toBe('The knight did not answer in time. Try again shortly.')
    mockGet.mockRejectedValue(new ApiError(503, 'x'))
    await act(() => result.current.fetchRecent('a'))
    expect(result.current.error).toBe('Session data is temporarily unavailable. Try again shortly.')
  })

  it('keeps the lists on an abort error', async () => {
    mockGet.mockResolvedValueOnce({ entries: [{ id: 'e' }] }).mockResolvedValueOnce({ nodes: [{ id: 'n' }] })
    const { result } = renderHook(() => useKnightSession())
    await act(() => result.current.fetchRecent('a'))
    await act(() => result.current.fetchTree('a'))
    mockGet.mockRejectedValue(abortError())
    await act(() => result.current.fetchRecent('a'))
    await act(() => result.current.fetchTree('a'))
    expect(result.current.recent).toHaveLength(1)
    expect(result.current.tree).toHaveLength(1)
    expect(result.current.error).toBeNull()
  })

  it.each(['recent', 'tree'] as const)('drops a superseded %s failure and response', async (kind) => {
    const a = deferred(), b = deferred()
    mockGet.mockReturnValueOnce(a.promise as Promise<never>).mockReturnValueOnce(b.promise as Promise<never>)
    const { result } = renderHook(() => useKnightSession())
    const run = () => (kind === 'recent' ? result.current.fetchRecent('a') : result.current.fetchTree('a'))
    let pa!: Promise<void>, pb!: Promise<void>
    act(() => { pa = run() })
    act(() => { pb = run() })
    await act(async () => { a.reject(new ApiError(500, 'x')); await pa })
    expect(result.current.error).toBeNull()
    await act(async () => { b.resolve({ entries: [{ id: 'e' }], nodes: [{ id: 'n' }] }); await pb })
    expect(result.current[kind]).toHaveLength(1)
  })

  it('drops a superseded successful response', async () => {
    const a = deferred(), b = deferred()
    mockGet.mockReturnValueOnce(a.promise as Promise<never>).mockReturnValueOnce(b.promise as Promise<never>)
    const { result } = renderHook(() => useKnightSession())
    let pa!: Promise<void>, pb!: Promise<void>
    act(() => { pa = result.current.fetchTree('a') })
    act(() => { pb = result.current.fetchTree('b') })
    await act(async () => { b.resolve({ nodes: [{ id: 'new' }] }); await pb })
    await act(async () => { a.resolve({ nodes: [{ id: 'old1' }, { id: 'old2' }] }); await pa })
    expect(result.current.tree).toEqual([{ id: 'new' }])
  })
})
