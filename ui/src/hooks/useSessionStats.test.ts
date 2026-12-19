import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useSessionStats, fetchSessionStats, sessionStatsUrl } from './useSessionStats'
import { SESSION_TIMEOUT_MS } from './useKnightSession'

const apiGet = vi.fn()
vi.mock('../lib/api', async (orig) => ({
  ...(await orig<typeof import('../lib/api')>()),
  apiGet: (...a: unknown[]) => apiGet(...a),
}))

const stats = (cost: number) => ({ session: { cost }, runtime: { uptime: 0, activeTasks: 0, model: '' } })

afterEach(() => { apiGet.mockReset() })

describe('useSessionStats', () => {
  it('fetches each knight with the session timeout and omits knights that fail', async () => {
    apiGet.mockImplementation((url: string) => url.includes('/b/') ? Promise.reject(new Error('no')) : Promise.resolve(stats(1)))
    const got = await fetchSessionStats(['a', 'b'])
    expect(Object.keys(got)).toEqual(['a'])
    expect(got.a.supported).toBe(true)
    expect(apiGet).toHaveBeenCalledWith(sessionStatsUrl('a'), expect.objectContaining({ timeoutMs: SESSION_TIMEOUT_MS }))
  })

  it('merges loads, or replaces the set with replace', async () => {
    apiGet.mockImplementation((url: string) => Promise.resolve(stats(url.includes('/a/') ? 1 : 2)))
    const { result } = renderHook(() => useSessionStats())
    await act(async () => { await result.current.load(['a']) })
    await act(async () => { await result.current.load(['b']) })
    expect(Object.keys(result.current.stats).sort()).toEqual(['a', 'b'])
    await act(async () => { await result.current.load(['b'], { replace: true }) })
    expect(Object.keys(result.current.stats)).toEqual(['b'])
  })

  it('refetches on every load instead of reusing an old answer', async () => {
    apiGet.mockResolvedValueOnce(stats(1)).mockResolvedValueOnce(stats(5))
    const { result } = renderHook(() => useSessionStats())
    await act(async () => { await result.current.load(['a']) })
    await act(async () => { await result.current.load(['a']) })
    expect(result.current.stats.a.session?.cost).toBe(5)
    expect(apiGet).toHaveBeenCalledTimes(2)
  })

  it('omits a knight whose answer is empty', async () => {
    apiGet.mockImplementation((url: string) => url.includes('/b/') ? Promise.resolve(null) : Promise.resolve(stats(1)))
    const got = await fetchSessionStats(['a', 'b'])
    expect(Object.keys(got)).toEqual(['a'])
  })

  it('keeps the stats already loaded when a load finds nothing', async () => {
    apiGet.mockImplementation((url: string) => url.includes('/a/') ? Promise.resolve(stats(1)) : Promise.reject(new Error('no')))
    const { result } = renderHook(() => useSessionStats())
    await act(async () => { await result.current.load(['a']) })
    const before = result.current.stats
    await act(async () => { await result.current.load(['b']) })
    expect(result.current.stats).toBe(before)
  })

  it('drops a replacing load that a newer replacing load overtakes', async () => {
    let finishFirst!: (v: unknown) => void
    apiGet.mockImplementation((url: string) => url.includes('/a/')
      ? new Promise(r => { finishFirst = r })
      : Promise.resolve(stats(2)))
    const { result } = renderHook(() => useSessionStats())
    let first!: Promise<unknown>
    await act(async () => {
      first = result.current.load(['a'], { replace: true })
      await result.current.load(['b'], { replace: true })
    })
    await act(async () => { finishFirst(stats(1)); await first })
    expect(Object.keys(result.current.stats)).toEqual(['b'])
  })
})
