import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { useKnightDetail } from './useKnightDetail'
import { apiGet } from '../../lib/api'
import type { Knight } from '../../hooks/useFleet'

vi.mock('../../lib/api', () => ({ apiGet: vi.fn() }))

describe('useKnightDetail', () => {
  beforeEach(() => vi.mocked(apiGet).mockReset())

  it('fetches the knight and exposes the detail', async () => {
    vi.mocked(apiGet).mockResolvedValue({ name: 'galahad', skillsList: ['a'] })
    const { result } = renderHook(() => useKnightDetail('galahad'))
    await waitFor(() => expect(result.current.detail?.name).toBe('galahad'))
    expect(apiGet).toHaveBeenCalledWith('/api/fleet/galahad', expect.objectContaining({ signal: expect.anything() }))
    expect(result.current.loading).toBe(false)
  })

  it('reports an error and refreshes on demand', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(apiGet).mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({ name: 'galahad' })
    const { result } = renderHook(() => useKnightDetail('galahad'))
    await waitFor(() => expect(result.current.error).toBe('boom'))
    act(() => result.current.refresh())
    await waitFor(() => expect(result.current.detail?.name).toBe('galahad'))
    expect(result.current.error).toBeNull()
  })

  it('does not fetch without a knight', () => {
    const { result } = renderHook(() => useKnightDetail(undefined))
    expect(apiGet).not.toHaveBeenCalled()
    expect(result.current.loading).toBe(false)
  })

  it('reports loading while the request is in flight', async () => {
    const req = deferred()
    vi.mocked(apiGet).mockImplementationOnce(() => req.promise)
    const { result } = renderHook(() => useKnightDetail('galahad'))
    await waitFor(() => expect(result.current.loading).toBe(true))
    await act(async () => req.resolve({ name: 'galahad' }))
    expect(result.current.loading).toBe(false)
    expect(result.current.detail?.name).toBe('galahad')
  })

  it('refresh does nothing without a knight', () => {
    const { result } = renderHook(() => useKnightDetail(undefined))
    act(() => result.current.refresh())
    expect(apiGet).not.toHaveBeenCalled()
  })

  it('refresh fetches the knight that is selected now, not the first one', async () => {
    vi.mocked(apiGet).mockResolvedValueOnce({ name: 'galahad' })
    const { result, rerender } = renderHook(({ name }) => useKnightDetail(name), {
      initialProps: { name: 'galahad' },
    })
    await waitFor(() => expect(result.current.detail?.name).toBe('galahad'))
    vi.mocked(apiGet).mockResolvedValueOnce({ name: 'lancelot' })
    rerender({ name: 'lancelot' })
    await waitFor(() => expect(result.current.detail?.name).toBe('lancelot'))
    vi.mocked(apiGet).mockResolvedValueOnce({ name: 'lancelot', skillsList: ['new'] })
    act(() => result.current.refresh())
    expect(apiGet).toHaveBeenLastCalledWith('/api/fleet/lancelot', expect.anything())
    await waitFor(() => expect(result.current.detail?.skillsList).toEqual(['new']))
  })

  it('replace swaps in a fresher record and drops the in-flight fetch', async () => {
    const req = deferred()
    vi.mocked(apiGet).mockImplementationOnce(() => req.promise)
    const { result } = renderHook(() => useKnightDetail('galahad'))
    await waitFor(() => expect(result.current.loading).toBe(true))
    const fresh = { name: 'galahad', skillsList: ['fresh'] } as Knight
    act(() => result.current.replace(fresh))
    expect(result.current.detail).toBe(fresh)
    expect(result.current.loading).toBe(false)
    await act(async () => req.resolve({ name: 'galahad', skillsList: ['stale'] }))
    expect(result.current.detail).toBe(fresh)
  })

  it('replace works before any fetch has started', () => {
    const { result } = renderHook(() => useKnightDetail(undefined))
    const fresh = { name: 'galahad' } as Knight
    act(() => result.current.replace(fresh))
    expect(result.current.detail).toBe(fresh)
  })

  it('clears the previous knight detail while the next one loads', async () => {
    const next = deferred()
    vi.mocked(apiGet).mockResolvedValueOnce({ name: 'galahad' })
    vi.mocked(apiGet).mockImplementationOnce(() => next.promise)
    const { result, rerender } = renderHook(({ name }) => useKnightDetail(name), {
      initialProps: { name: 'galahad' },
    })
    await waitFor(() => expect(result.current.detail?.name).toBe('galahad'))
    rerender({ name: 'lancelot' })
    expect(result.current.detail).toBeNull()
    await act(async () => next.resolve({ name: 'lancelot' }))
    expect(result.current.detail?.name).toBe('lancelot')
  })

  it('ignores a superseded response and keeps loading for the newer knight', async () => {
    const first = deferred()
    const second = deferred()
    vi.mocked(apiGet)
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise)
    const { result, rerender } = renderHook(({ name }) => useKnightDetail(name), {
      initialProps: { name: 'galahad' },
    })
    rerender({ name: 'lancelot' })
    await act(async () => first.resolve({ name: 'galahad' }))
    expect(result.current.detail).toBeNull()
    expect(result.current.loading).toBe(true)
    await act(async () => second.resolve({ name: 'lancelot' }))
    expect(result.current.detail?.name).toBe('lancelot')
    expect(result.current.loading).toBe(false)
  })

  it('ignores a superseded error', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    consoleError.mockClear()
    const first = deferred()
    const second = deferred()
    vi.mocked(apiGet)
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise)
    const { result, rerender } = renderHook(({ name }) => useKnightDetail(name), {
      initialProps: { name: 'galahad' },
    })
    rerender({ name: 'lancelot' })
    await act(async () => first.reject(new Error('late failure')))
    expect(result.current.error).toBeNull()
    expect(consoleError).not.toHaveBeenCalled()
    await act(async () => second.resolve({ name: 'lancelot' }))
    expect(result.current.error).toBeNull()
    expect(result.current.detail?.name).toBe('lancelot')
  })

  it('aborts the in-flight request on unmount', () => {
    vi.mocked(apiGet).mockImplementationOnce(() => new Promise(() => {}))
    const { unmount } = renderHook(() => useKnightDetail('galahad'))
    const signal = vi.mocked(apiGet).mock.calls[0][1]?.signal
    expect(signal?.aborted).toBe(false)
    unmount()
    expect(signal?.aborted).toBe(true)
  })
})

/** A promise the test settles by hand, to hold a request in flight. */
function deferred() {
  let resolve!: (value: unknown) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<unknown>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}
