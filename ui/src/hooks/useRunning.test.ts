import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { ApiError } from '../lib/api'
import { useRunning } from './useRunning'

let listener: ((data: unknown) => void) | null = null
const wsState = {
  connected: true,
  subscribeTopic: vi.fn((_topic: string, fn: (data: unknown) => void) => {
    listener = fn
    return () => { listener = null }
  }),
}
vi.mock('./useWebSocket', () => ({ useWebSocket: () => wsState }))

const apiGet = vi.fn()
vi.mock('../lib/api', async (orig) => ({
  ...(await orig<typeof import('../lib/api')>()),
  apiGet: (...args: unknown[]) => apiGet(...args),
}))

const t = (taskId: string, status = 'running') => ({ taskId, knight: 'galahad', status, startedAt: '2026-11-24T10:00:00Z' })

const deferred = () => {
  let resolve!: (v: unknown) => void
  let reject!: (e: unknown) => void
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
const keys = (m: ReadonlyMap<string, unknown>) => [...m.keys()].sort()

beforeEach(() => {
  listener = null
  wsState.connected = true
  apiGet.mockReset()
})

describe('useRunning', () => {
  it('loads the snapshot then applies running deltas', async () => {
    apiGet.mockResolvedValue({ tasks: [t('a')] })
    const { result } = renderHook(() => useRunning())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(apiGet).toHaveBeenCalledWith('/api/running', expect.anything())
    expect([...result.current.tasks.keys()]).toEqual(['a'])

    act(() => listener!({ op: 'upsert', task: t('b') }))
    expect([...result.current.tasks.keys()].sort()).toEqual(['a', 'b'])
    act(() => listener!({ op: 'upsert', task: t('a', 'lost') }))
    expect(result.current.tasks.get('a')!.status).toBe('lost')
    act(() => listener!({ op: 'remove', taskId: 'b' }))
    expect([...result.current.tasks.keys()]).toEqual(['a'])
    act(() => listener!({ op: 'garbage' }))
    expect(result.current.tasks.size).toBe(1)
  })

  it('does not resurrect a task that finished while the snapshot was loading', async () => {
    let resolve!: (v: unknown) => void
    apiGet.mockReturnValue(new Promise((r) => { resolve = r }))
    const { result } = renderHook(() => useRunning())
    act(() => listener!({ op: 'remove', taskId: 'a' }))
    act(() => listener!({ op: 'upsert', task: t('c') }))
    await act(async () => { resolve({ tasks: [t('a'), t('b')] }) })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect([...result.current.tasks.keys()].sort()).toEqual(['b', 'c'])
  })

  it('flags an API without /api/running as unavailable', async () => {
    apiGet.mockRejectedValue(new ApiError(404, 'not found'))
    const { result } = renderHook(() => useRunning())
    await waitFor(() => expect(result.current.unavailable).toBe(true))
    expect(result.current.error).toBeNull()
  })

  it('surfaces other errors', async () => {
    apiGet.mockRejectedValue(new ApiError(500, 'boom'))
    const { result } = renderHook(() => useRunning())
    await waitFor(() => expect(result.current.error).toBe('boom'))
  })

  it('refresh reloads the snapshot after an error', async () => {
    apiGet.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({ tasks: [t('a')] })
    const { result } = renderHook(() => useRunning())
    await waitFor(() => expect(result.current.error).toBe('boom'))
    act(() => result.current.refresh())
    await waitFor(() => expect(result.current.error).toBeNull())
    expect(apiGet).toHaveBeenCalledTimes(2)
    expect([...result.current.tasks.keys()]).toEqual(['a'])
  })

  it('starts loading, not unavailable, with no error and subscribes to the running topic', async () => {
    const d = deferred()
    apiGet.mockReturnValue(d.promise)
    const { result } = renderHook(() => useRunning())
    expect(result.current.loading).toBe(true)
    expect(result.current.unavailable).toBe(false)
    expect(result.current.error).toBeNull()
    expect(wsState.subscribeTopic).toHaveBeenCalledWith('running', expect.any(Function))
    await act(async () => { d.resolve({ tasks: [] }) })
    expect(result.current.loading).toBe(false)
  })

  it('passes an abort signal to the fetch and aborts it on unmount', async () => {
    apiGet.mockReturnValue(new Promise(() => {}))
    const { unmount } = renderHook(() => useRunning())
    const opts = apiGet.mock.calls[0][1] as { signal: AbortSignal }
    expect(opts.signal).toBeInstanceOf(AbortSignal)
    expect(opts.signal.aborted).toBe(false)
    unmount()
    expect(opts.signal.aborted).toBe(true)
  })

  it('re-subscribes when subscribeTopic changes', () => {
    apiGet.mockReturnValue(new Promise(() => {}))
    const { result, rerender } = renderHook(() => useRunning())
    expect(listener).not.toBeNull()
    const second = vi.fn((_t: string, fn: (data: unknown) => void) => {
      listener = fn
      return () => { listener = null }
    })
    const first = wsState.subscribeTopic
    wsState.subscribeTopic = second
    rerender()
    wsState.subscribeTopic = first
    expect(second).toHaveBeenCalledWith('running', expect.any(Function))
    act(() => listener!({ op: 'snapshot', tasks: [t('z')] }))
    expect(keys(result.current.tasks)).toEqual(['z'])
  })

  it('reports loading on every render until the first fetch settles', async () => {
    const d = deferred()
    apiGet.mockReturnValue(d.promise)
    const seen: boolean[] = []
    const { result } = renderHook(() => {
      const r = useRunning()
      seen.push(r.loading)
      return r
    })
    expect(seen[0]).toBe(true)
    expect(seen.every(Boolean)).toBe(true)
    await act(async () => { d.resolve({ tasks: [] }) })
    expect(result.current.loading).toBe(false)
  })

  it('refresh can be called repeatedly, refetching each time', async () => {
    apiGet.mockResolvedValue({ tasks: [] })
    const { result } = renderHook(() => useRunning())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(apiGet).toHaveBeenCalledTimes(1)
    act(() => result.current.refresh())
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2))
    act(() => result.current.refresh())
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(3))
  })

  it('a snapshot delta during loading discards earlier replayed deltas', async () => {
    const d = deferred()
    apiGet.mockReturnValue(d.promise)
    const { result } = renderHook(() => useRunning())
    act(() => listener!({ op: 'remove', taskId: 'a' }))
    act(() => listener!({ op: 'snapshot', tasks: [t('x')] }))
    await act(async () => { d.resolve({ tasks: [t('a'), t('b')] }) })
    expect(keys(result.current.tasks)).toEqual(['a', 'b'])
  })

  it('does not refetch when the socket drops, but refetches on reconnect', async () => {
    apiGet.mockResolvedValue({ tasks: [t('a')] })
    const { result, rerender } = renderHook(() => useRunning())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(apiGet).toHaveBeenCalledTimes(1)
    wsState.connected = false
    rerender()
    expect(apiGet).toHaveBeenCalledTimes(1)
    expect(result.current.loading).toBe(false)
    wsState.connected = true
    rerender()
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2))
  })

  it('fetches on mount while disconnected, and a manual refresh refetches while disconnected', async () => {
    wsState.connected = false
    apiGet.mockResolvedValue({ tasks: [t('a')] })
    const { result } = renderHook(() => useRunning())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(apiGet).toHaveBeenCalledTimes(1)
    const d = deferred()
    apiGet.mockReturnValue(d.promise)
    act(() => result.current.refresh())
    expect(apiGet).toHaveBeenCalledTimes(2)
    expect(result.current.loading).toBe(true)
    await act(async () => { d.resolve({ tasks: [t('b')] }) })
    expect(keys(result.current.tasks)).toEqual(['b'])
    expect(result.current.loading).toBe(false)
  })

  it('clears unavailable and error after a successful reload', async () => {
    apiGet.mockRejectedValueOnce(new ApiError(404, 'nope')).mockResolvedValueOnce({ tasks: [t('a')] })
    const { result } = renderHook(() => useRunning())
    await waitFor(() => expect(result.current.unavailable).toBe(true))
    act(() => result.current.refresh())
    await waitFor(() => expect(result.current.unavailable).toBe(false))
    expect(keys(result.current.tasks)).toEqual(['a'])
  })

  it('ignores a stale response that settles after a newer reload', async () => {
    const first = deferred()
    const second = deferred()
    apiGet.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { result } = renderHook(() => useRunning())
    act(() => result.current.refresh())
    await act(async () => { second.resolve({ tasks: [t('new')] }) })
    expect(result.current.loading).toBe(false)
    await act(async () => { first.resolve({ tasks: [t('old')] }) })
    expect(keys(result.current.tasks)).toEqual(['new'])
  })

  it('a stale request settling does not end loading of the newer one', async () => {
    const first = deferred()
    const second = deferred()
    apiGet.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { result } = renderHook(() => useRunning())
    act(() => result.current.refresh())
    await act(async () => { first.resolve({ tasks: [t('old')] }) })
    expect(result.current.loading).toBe(true)
    expect(result.current.tasks.size).toBe(0)
  })

  it('a stale failure after a newer reload sets no error', async () => {
    const first = deferred()
    const second = deferred()
    apiGet.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { result } = renderHook(() => useRunning())
    act(() => result.current.refresh())
    await act(async () => { first.reject(new Error('late')) })
    expect(result.current.error).toBeNull()
    expect(result.current.unavailable).toBe(false)
  })

  it('a stale 404 after a newer reload does not mark unavailable', async () => {
    const first = deferred()
    const second = deferred()
    apiGet.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { result } = renderHook(() => useRunning())
    act(() => result.current.refresh())
    await act(async () => { first.reject(new ApiError(404, 'nope')) })
    expect(result.current.unavailable).toBe(false)
  })

  it('ignores an AbortError even when the request was not aborted by us', async () => {
    const e = new Error('aborted')
    e.name = 'AbortError'
    apiGet.mockRejectedValue(e)
    const { result } = renderHook(() => useRunning())
    await act(async () => {})
    expect(result.current.error).toBeNull()
    expect(result.current.unavailable).toBe(false)
  })

  it('uses a generic message for a non-Error rejection', async () => {
    apiGet.mockRejectedValue(undefined)
    const { result } = renderHook(() => useRunning())
    await waitFor(() => expect(result.current.error).toBe('Failed to load running tasks'))
  })

  it('keeps replaying deltas for the current fetch after a stale one settles', async () => {
    const first = deferred()
    const second = deferred()
    apiGet.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { result } = renderHook(() => useRunning())
    act(() => result.current.refresh())
    await act(async () => { first.resolve({ tasks: [] }) })
    act(() => listener!({ op: 'remove', taskId: 'a' }))
    await act(async () => { second.resolve({ tasks: [t('a'), t('b')] }) })
    expect(keys(result.current.tasks)).toEqual(['b'])
  })
})
