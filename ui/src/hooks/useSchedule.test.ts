import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useSchedule } from './useSchedule'

const apiGet = vi.fn()
vi.mock('../lib/api', () => ({ apiGet: (...a: unknown[]) => apiGet(...a) }))

describe('useSchedule', () => {
  afterEach(() => apiGet.mockReset())

  it('loads the schedule by namespace and name', async () => {
    apiGet.mockResolvedValue({ name: 'nightly', namespace: 'rt' })
    const { result } = renderHook(() => useSchedule('rt', 'nightly', 0))
    expect(result.current.loading).toBe(true)
    await waitFor(() => expect(result.current.data?.name).toBe('nightly'))
    expect(apiGet.mock.calls[0][0]).toBe('/api/schedules/rt/nightly')
    expect(result.current.error).toBeNull()
  })

  it('fetches nothing without a name', () => {
    const { result } = renderHook(() => useSchedule('rt', undefined, 0))
    expect(apiGet).not.toHaveBeenCalled()
    expect(result.current).toMatchObject({ data: null, loading: false, error: null })
  })

  it('shares one request between two users of the same schedule', async () => {
    apiGet.mockResolvedValue({ name: 'nightly', namespace: 'rt' })
    const a = renderHook(() => useSchedule('rt', 'nightly', 15000))
    const b = renderHook(() => useSchedule('rt', 'nightly', 0))
    await waitFor(() => expect(b.result.current.data?.name).toBe('nightly'))
    expect(a.result.current.data?.name).toBe('nightly')
    expect(apiGet).toHaveBeenCalledTimes(1)
  })

  it('reports a failure as an error, not as no schedule', async () => {
    apiGet.mockRejectedValue(Object.assign(new Error('forbidden'), { status: 403 }))
    const { result } = renderHook(() => useSchedule('rt', 'nightly', 0))
    await waitFor(() => expect(result.current.error).toBe('forbidden'))
    expect(result.current).toMatchObject({ data: null, loading: false, errorStatus: 403 })
  })
})
