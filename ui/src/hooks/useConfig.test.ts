import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useConfig } from './useConfig'

const apiGet = vi.fn()
vi.mock('../lib/api', () => ({ apiGet: (...a: unknown[]) => apiGet(...a) }))

describe('useConfig', () => {
  afterEach(() => {
    apiGet.mockReset()
    vi.useRealTimers()
  })

  it('is empty while loading, then returns the config', async () => {
    apiGet.mockResolvedValue({ fleetPrefix: 'fleet', namespace: 'roundtable' })
    const { result } = renderHook(() => useConfig())
    expect(result.current).toEqual({})
    await waitFor(() => expect(result.current).toEqual({ fleetPrefix: 'fleet', namespace: 'roundtable' }))
    expect(apiGet.mock.calls[0][0]).toBe('/api/config')
  })

  it('stays empty when the request fails or answers null', async () => {
    apiGet.mockRejectedValue(new Error('down'))
    const failed = renderHook(() => useConfig())
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1))
    await new Promise((r) => setTimeout(r, 0))
    expect(failed.result.current).toEqual({})
    failed.unmount()

    apiGet.mockResolvedValue(null)
    const empty = renderHook(() => useConfig())
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2))
    await new Promise((r) => setTimeout(r, 0))
    expect(empty.result.current).toEqual({})
  })

  it('shares one request between callers and does not poll', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    apiGet.mockResolvedValue({ namespace: 'ns' })
    const a = renderHook(() => useConfig())
    const b = renderHook(() => useConfig())
    await waitFor(() => expect(b.result.current.namespace).toBe('ns'))
    expect(a.result.current.namespace).toBe('ns')
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(apiGet).toHaveBeenCalledTimes(1)
  })

  it('aborts the request on unmount', async () => {
    let signal: AbortSignal | undefined
    apiGet.mockImplementation((_url: string, init?: { signal?: AbortSignal }) => {
      signal = init?.signal
      return new Promise(() => {})
    })
    const { unmount } = renderHook(() => useConfig())
    await waitFor(() => expect(apiGet).toHaveBeenCalled())
    unmount()
    expect(signal?.aborted).toBe(true)
  })
})
