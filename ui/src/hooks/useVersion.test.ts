import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useVersion } from './useVersion'

const apiGet = vi.fn()
vi.mock('../lib/api', () => ({ apiGet: (...a: unknown[]) => apiGet(...a) }))

describe('useVersion', () => {
  afterEach(() => {
    apiGet.mockReset()
    vi.useRealTimers()
  })

  it('is null while loading, then returns the version', async () => {
    apiGet.mockResolvedValue({ version: '1.2.3', commit: 'abc' })
    const { result } = renderHook(() => useVersion())
    expect(result.current).toBeNull()
    await waitFor(() => expect(result.current).toEqual({ version: '1.2.3', commit: 'abc' }))
    expect(apiGet).toHaveBeenCalledTimes(1)
    expect(apiGet.mock.calls[0][0]).toBe('/api/version')
  })

  it('stays null when the request fails', async () => {
    apiGet.mockRejectedValue(new Error('down'))
    const { result } = renderHook(() => useVersion())
    await waitFor(() => expect(apiGet).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 0))
    expect(result.current).toBeNull()
  })

  it('does not poll', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    apiGet.mockResolvedValue({ version: '1.2.3' })
    const { result } = renderHook(() => useVersion())
    await waitFor(() => expect(result.current?.version).toBe('1.2.3'))
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(apiGet).toHaveBeenCalledTimes(1)
  })

  it('aborts the request on unmount', async () => {
    let signal: AbortSignal | undefined
    apiGet.mockImplementation((_url: string, init?: { signal?: AbortSignal }) => {
      signal = init?.signal
      return new Promise(() => {})
    })
    const { unmount } = renderHook(() => useVersion())
    await waitFor(() => expect(apiGet).toHaveBeenCalled())
    expect(signal?.aborted).toBe(false)
    unmount()
    expect(signal?.aborted).toBe(true)
  })
})
