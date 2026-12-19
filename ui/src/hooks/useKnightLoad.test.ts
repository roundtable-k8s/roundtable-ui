import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useKnightLoad, parseKnightLoad } from './useKnightLoad'
import { apiGet, ApiError } from '../lib/api'
import { namespacedKey } from '../lib/keys'

vi.mock('../lib/api', async (orig) => ({ ...(await orig<typeof import('../lib/api')>()), apiGet: vi.fn() }))
const mockGet = vi.mocked(apiGet)

beforeEach(() => { mockGet.mockReset() })

describe('parseKnightLoad', () => {
  it('reads {knights} and bare lists, keyed by namespace/name, skipping knights without queue', () => {
    const body = { knights: [
      { name: 'galahad', namespace: 'prod', queue: { pending: 2, inFlight: 1 } },
      { name: 'kay', queue: { pending: 0, inFlight: 0 } },
      { name: 'patsy' },
      { name: 'bad', queue: { pending: 'x', inFlight: 0 } },
    ] }
    const map = parseKnightLoad(body)
    expect([...map.keys()]).toEqual(['prod/galahad', '/kay'])
    expect(map.get('prod/galahad')).toEqual({ pending: 2, inFlight: 1 })
    expect(parseKnightLoad([{ name: 'kay', queue: { pending: 1, inFlight: 0 } }]).get('/kay')).toEqual({ pending: 1, inFlight: 0 })
    expect(parseKnightLoad(null).size).toBe(0)
    expect(namespacedKey({ name: 'kay' })).toBe('/kay')
  })

  it('keeps only counts that are finite numbers of zero or more', () => {
    const bad: unknown[] = [null, undefined, '5', '', -1, Infinity, -Infinity, { n: 1 }, [1]]
    for (const v of bad) {
      const map = parseKnightLoad([{ name: 'kay', queue: { pending: v, inFlight: 0 } }])
      expect(map.size, `pending ${String(v)}`).toBe(0)
      const map2 = parseKnightLoad([{ name: 'kay', queue: { pending: 0, inFlight: v } }])
      expect(map2.size, `inFlight ${String(v)}`).toBe(0)
    }
    expect(parseKnightLoad([{ name: 'kay', queue: { pending: 0, inFlight: 0 } }]).get('/kay')).toEqual({ pending: 0, inFlight: 0 })
  })

  it('skips null and non-object entries without throwing', () => {
    const body = { knights: [null, 'galahad', 5, { name: 'kay', queue: { pending: 1, inFlight: 0 } }] }
    expect([...parseKnightLoad(body).keys()]).toEqual(['/kay'])
    // a function can carry name and queue, but only objects are read
    const fn = Object.assign(() => undefined, { queue: { pending: 1, inFlight: 0 } })
    Object.defineProperty(fn, 'name', { value: 'galahad' })
    expect(parseKnightLoad([fn]).size).toBe(0)
  })

  it('skips a knight without a name or with an empty or non-string name', () => {
    const queue = { pending: 1, inFlight: 0 }
    expect(parseKnightLoad([{ queue }]).size).toBe(0)
    expect(parseKnightLoad([{ name: '', queue }]).size).toBe(0)
    expect(parseKnightLoad([{ name: 7, queue }]).size).toBe(0)
  })

  it('ignores a namespace that is not a string', () => {
    const queue = { pending: 1, inFlight: 0 }
    expect([...parseKnightLoad([{ name: 'kay', namespace: 42, queue }]).keys()]).toEqual(['/kay'])
    expect([...parseKnightLoad([{ name: 'kay', namespace: null, queue }]).keys()]).toEqual(['/kay'])
  })
})

describe('useKnightLoad', () => {
  it('returns the queue counts from /api/chat/knights?load=true', async () => {
    mockGet.mockResolvedValue({ knights: [{ name: 'galahad', queue: { pending: 2, inFlight: 1 } }] })
    const { result } = renderHook(() => useKnightLoad())
    await waitFor(() => expect(result.current.get('/galahad')).toEqual({ pending: 2, inFlight: 1 }))
    expect(mockGet.mock.calls[0][0]).toBe('/api/chat/knights?load=true')
  })

  it('gives an empty map on an error, without throwing', async () => {
    mockGet.mockRejectedValue(new ApiError(503, 'gateway not configured'))
    const { result } = renderHook(() => useKnightLoad())
    await waitFor(() => expect(mockGet).toHaveBeenCalled())
    await waitFor(() => expect(result.current.size).toBe(0))
  })
})
