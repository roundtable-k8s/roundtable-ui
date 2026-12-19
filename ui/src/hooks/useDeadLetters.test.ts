import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useDeadLetters, deadLettersUrl } from './useDeadLetters'
import { useOpenDeadLetters } from './useOpenDeadLetters'

const apiGet = vi.fn()
vi.mock('../lib/api', async (orig) => ({
  ...(await orig<typeof import('../lib/api')>()),
  apiGet: (...a: unknown[]) => apiGet(...a),
}))

afterEach(() => { apiGet.mockReset() })

describe('useDeadLetters', () => {
  it('builds the list URL for a state', () => {
    expect(deadLettersUrl()).toBe('/api/dead-letters')
    expect(deadLettersUrl('all')).toBe('/api/dead-letters')
    expect(deadLettersUrl('open')).toBe('/api/dead-letters?state=open')
  })

  it('lists every state when no state is given', async () => {
    apiGet.mockResolvedValue({ deadLetters: [] })
    renderHook(() => useDeadLetters())
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith('/api/dead-letters', expect.anything()))
  })

  it('loads the list once and shares it between views of the same state', async () => {
    apiGet.mockResolvedValue({ deadLetters: [{ taskId: '1' }], total: 1 })
    const a = renderHook(() => useDeadLetters('all'))
    const b = renderHook(() => useDeadLetters('all'))
    await waitFor(() => expect(a.result.current.data?.deadLetters).toHaveLength(1))
    expect(b.result.current.data?.total).toBe(1)
    expect(apiGet).toHaveBeenCalledTimes(1)
    expect(apiGet).toHaveBeenCalledWith('/api/dead-letters', expect.objectContaining({ signal: expect.anything() }))
  })

  it('shares the open list with the nav badge', async () => {
    apiGet.mockResolvedValue({ deadLetters: [{ taskId: '1' }, { taskId: '2' }] })
    const page = renderHook(() => useDeadLetters('open'))
    const badge = renderHook(() => useOpenDeadLetters(''))
    await waitFor(() => expect(badge.result.current.count).toBe(2))
    expect(page.result.current.data?.deadLetters).toHaveLength(2)
    expect(apiGet).toHaveBeenCalledTimes(1)
  })

  it('reports an error with no data, not an empty list', async () => {
    apiGet.mockRejectedValue(new Error('gateway down'))
    const { result } = renderHook(() => useDeadLetters('retried'))
    await waitFor(() => expect(result.current.error).toBe('gateway down'))
    expect(result.current.data).toBeNull()
    expect(result.current.loading).toBe(false)
  })
})
