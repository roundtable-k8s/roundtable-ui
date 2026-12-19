import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import { usePolledFetch } from './usePolledFetch'
import { useRoundTables, useTables } from './useTables'

vi.mock('./usePolledFetch', () => ({ usePolledFetch: vi.fn() }))

const polled = vi.mocked(usePolledFetch)
const serve = (data: unknown) => {
  const result: ReturnType<typeof usePolledFetch> = { data, loading: false, error: null, errorStatus: undefined, updatedAt: null, refresh: () => {} }
  polled.mockReturnValue(result)
}

beforeEach(() => {
  polled.mockReset()
})

describe('useRoundTables', () => {
  it('returns the RoundTables the API sent', () => {
    const rts = [{ name: 'personal' }, { name: 'roundtable-dev' }]
    serve(rts)
    const { result } = renderHook(() => useRoundTables())
    expect(result.current).toEqual(rts)
  })

  it('returns an empty list when the data is not an array', () => {
    serve(null)
    const { result } = renderHook(() => useRoundTables())
    expect(result.current).toEqual([])
  })

  it('returns an empty list for an error object in place of the array', () => {
    serve({ error: 'boom' })
    const { result } = renderHook(() => useRoundTables())
    expect(result.current).toEqual([])
  })

  it('polls /api/roundtables with the interval it was given, 30s by default', () => {
    serve([])
    renderHook(() => useRoundTables())
    expect(polled).toHaveBeenLastCalledWith('/api/roundtables', 30000, [])
    renderHook(() => useRoundTables(5000))
    expect(polled).toHaveBeenLastCalledWith('/api/roundtables', 5000, [])
  })
})

describe('useTables', () => {
  it('returns the RoundTable names sorted alphabetically', () => {
    serve([{ name: 'roundtable-dev' }, { name: 'personal' }, { name: 'mission-ops' }])
    const { result } = renderHook(() => useTables())
    expect(result.current).toEqual(['mission-ops', 'personal', 'roundtable-dev'])
  })

  it('keeps names in order when they are already sorted', () => {
    serve([{ name: 'a' }, { name: 'b' }])
    const { result } = renderHook(() => useTables())
    expect(result.current).toEqual(['a', 'b'])
  })

  it('returns an empty list when there are no RoundTables', () => {
    serve([])
    const { result } = renderHook(() => useTables())
    expect(result.current).toEqual([])
  })

  it('returns an empty list when the data is not an array', () => {
    serve(undefined)
    const { result } = renderHook(() => useTables())
    expect(result.current).toEqual([])
  })
})
