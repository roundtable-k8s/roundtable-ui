import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useHistoryIndex } from './useHistory'
import { resetPolledStore } from '../lib/polledStore'
import { ApiError } from '../lib/api'

const apiGet = vi.fn()
vi.mock('../lib/api', async (orig) => ({
  ...(await orig<typeof import('../lib/api')>()),
  apiGet: (...a: unknown[]) => apiGet(...a),
}))

const limits = { maxRangeSeconds: 86400, minStepSeconds: 60, maxStepSeconds: 86400, maxPoints: 1000 }

afterEach(() => {
  apiGet.mockReset()
  resetPolledStore()
})

describe('useHistoryIndex', () => {
  it('reports the index when history is configured', async () => {
    apiGet.mockResolvedValue({ configured: true, queries: [], limits })
    const { result } = renderHook(() => useHistoryIndex())
    await waitFor(() => expect(result.current.index).not.toBeNull())
    expect(result.current.notConfigured).toBe(false)
    expect(apiGet).toHaveBeenCalledWith('/api/history', expect.anything())
  })

  it('is not configured when the index says so', async () => {
    apiGet.mockResolvedValue({ configured: false, queries: [], limits })
    const { result } = renderHook(() => useHistoryIndex())
    await waitFor(() => expect(result.current.notConfigured).toBe(true))
    expect(result.current.index).toBeNull()
  })

  it('is not configured when the server answers 503', async () => {
    apiGet.mockRejectedValue(new ApiError(503, '503 Service Unavailable'))
    const { result } = renderHook(() => useHistoryIndex())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.notConfigured).toBe(true)
    expect(result.current.index).toBeNull()
  })

  it('does not call a different failure "not configured"', async () => {
    apiGet.mockRejectedValue(new ApiError(500, '500 Internal Server Error'))
    const { result } = renderHook(() => useHistoryIndex())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.notConfigured).toBe(false)
    expect(result.current.index).toBeNull()
  })

  it('does not fetch when disabled, and is not "not configured"', () => {
    const { result } = renderHook(() => useHistoryIndex(false))
    expect(apiGet).not.toHaveBeenCalled()
    expect(result.current.notConfigured).toBe(false)
    expect(result.current.index).toBeNull()
  })
})
