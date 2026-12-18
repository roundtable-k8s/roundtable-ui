import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { ApiError } from '../lib/api'
import { useCards, type CardsState } from './useCards'
import { galahadCard, patsyCard } from '../test/fixtures/cards'

let listener: ((data: unknown) => void) | null = null
let subscribedTopic = ''
const wsState = {
  connected: true,
  subscribeTopic: vi.fn((topic: string, fn: (data: unknown) => void) => {
    subscribedTopic = topic
    listener = fn
    return () => { listener = null }
  }),
}
const originalSubscribe = wsState.subscribeTopic
vi.mock('./useWebSocket', () => ({ useWebSocket: () => wsState }))

const apiGet = vi.fn()
vi.mock('../lib/api', async (orig) => ({
  ...(await orig<typeof import('../lib/api')>()),
  apiGet: (...args: unknown[]) => apiGet(...args),
}))

beforeEach(() => {
  listener = null
  apiGet.mockReset()
  wsState.connected = true
  wsState.subscribeTopic = originalSubscribe
})

describe('useCards', () => {
  it('loads /api/cards then applies cards pushes', async () => {
    apiGet.mockResolvedValue({ cards: [galahadCard] })
    const { result } = renderHook(() => useCards())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(apiGet).toHaveBeenCalledWith('/api/cards', expect.anything())
    expect(subscribedTopic).toBe('cards')
    expect([...result.current.cards.keys()]).toEqual(['personal.galahad'])

    act(() => listener!(patsyCard))
    expect([...result.current.cards.keys()].sort()).toEqual(['personal.galahad', 'personal.patsy'])
    act(() => listener!({ ...galahadCard, live: false }))
    expect(result.current.cards.get('personal.galahad')!.live).toBe(false)
    act(() => listener!({ table: 'personal', knight: 'patsy', deleted: true }))
    expect([...result.current.cards.keys()]).toEqual(['personal.galahad'])
    act(() => listener!('garbage'))
    expect(result.current.cards.size).toBe(1)
  })

  it('replays pushes that arrive while the snapshot loads', async () => {
    let resolve!: (v: unknown) => void
    apiGet.mockReturnValue(new Promise((r) => { resolve = r }))
    const { result } = renderHook(() => useCards())
    act(() => listener!({ table: 'personal', knight: 'galahad', deleted: true }))
    act(() => listener!(patsyCard))
    await act(async () => { resolve({ cards: [galahadCard] }) })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect([...result.current.cards.keys()]).toEqual(['personal.patsy'])
  })

  it('treats a missing endpoint as no cards, without an error', async () => {
    apiGet.mockRejectedValue(new ApiError(404, 'not found'))
    const { result } = renderHook(() => useCards())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.unavailable).toBe(true)
    expect(result.current.cards.size).toBe(0)
  })

  it('starts loading with no unavailable flag, and clears nothing on success', async () => {
    apiGet.mockResolvedValue({ cards: [] })
    const seen: CardsState[] = []
    const { result } = renderHook(() => {
      const state = useCards()
      seen.push(state)
      return state
    })
    expect(seen[0]).toMatchObject({ loading: true, unavailable: false })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.unavailable).toBe(false)
  })

  it('moves its cards subscription to a new subscribeTopic', async () => {
    apiGet.mockResolvedValue({ cards: [] })
    const { result, rerender } = renderHook(() => useCards())
    await waitFor(() => expect(result.current.loading).toBe(false))
    const next = vi.fn((_topic: string, fn: (data: unknown) => void) => {
      listener = fn
      return () => { listener = null }
    })
    wsState.subscribeTopic = next
    rerender()
    expect(next).toHaveBeenCalledWith('cards', expect.any(Function))
    act(() => listener!(patsyCard))
    expect([...result.current.cards.keys()]).toEqual(['personal.patsy'])
  })

  it('re-syncs on reconnect, but not while the socket is down', async () => {
    apiGet.mockResolvedValue({ cards: [galahadCard] })
    const { result, rerender } = renderHook(() => useCards())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(apiGet).toHaveBeenCalledTimes(1)

    wsState.connected = false
    rerender()
    expect(apiGet).toHaveBeenCalledTimes(1)

    let resolve!: (v: unknown) => void
    apiGet.mockReturnValueOnce(new Promise((r) => { resolve = r }))
    wsState.connected = true
    rerender()
    expect(apiGet).toHaveBeenCalledTimes(2)
    expect(result.current.loading).toBe(true)
    await act(async () => { resolve({ cards: [patsyCard] }) })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect([...result.current.cards.keys()]).toEqual(['personal.patsy'])
  })

  it('aborts the snapshot request when the hook unmounts', () => {
    apiGet.mockReturnValue(new Promise(() => {}))
    const { unmount } = renderHook(() => useCards())
    const signal = apiGet.mock.calls[0][1].signal as AbortSignal
    expect(signal.aborted).toBe(false)
    unmount()
    expect(signal.aborted).toBe(true)
  })

  it('ignores a superseded snapshot that settles after the newer one', async () => {
    let resolveA!: (v: unknown) => void
    let resolveB!: (v: unknown) => void
    apiGet
      .mockReturnValueOnce(new Promise((r) => { resolveA = r }))
      .mockReturnValueOnce(new Promise((r) => { resolveB = r }))
    const { result, rerender } = renderHook(() => useCards())
    wsState.connected = false
    rerender()
    wsState.connected = true
    rerender()
    expect(apiGet).toHaveBeenCalledTimes(2)

    await act(async () => { resolveA({ cards: [galahadCard] }) })
    expect(result.current.cards.size).toBe(0)
    expect(result.current.loading).toBe(true)

    act(() => listener!(patsyCard))
    await act(async () => { resolveB({ cards: [] }) })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect([...result.current.cards.keys()]).toEqual(['personal.patsy'])
  })

  it('keeps recording pushes for the newest snapshot after a superseded one settles', async () => {
    let resolveA!: (v: unknown) => void
    let resolveB!: (v: unknown) => void
    apiGet
      .mockReturnValueOnce(new Promise((r) => { resolveA = r }))
      .mockReturnValueOnce(new Promise((r) => { resolveB = r }))
    const { result, rerender } = renderHook(() => useCards())
    wsState.connected = false
    rerender()
    wsState.connected = true
    rerender()

    await act(async () => { resolveA({ cards: [] }) })
    act(() => listener!(patsyCard))
    await act(async () => { resolveB({ cards: [galahadCard] }) })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect([...result.current.cards.keys()].sort()).toEqual(['personal.galahad', 'personal.patsy'])
  })

  it('ignores a superseded request that fails with a 404', async () => {
    let rejectA!: (e: unknown) => void
    apiGet.mockReturnValueOnce(new Promise((_, r) => { rejectA = r }))
    const { result, rerender } = renderHook(() => useCards())
    wsState.connected = false
    rerender()
    await act(async () => { rejectA(new ApiError(404, 'not found')) })
    expect(result.current.unavailable).toBe(false)
  })

  it('flags only a 404 as unavailable; other failures leave the flag alone', async () => {
    const failures: unknown[] = [new ApiError(500, 'boom'), new TypeError('network down'), undefined]
    for (const failure of failures) {
      apiGet.mockRejectedValueOnce(failure)
      const { result, unmount } = renderHook(() => useCards())
      await waitFor(() => expect(result.current.loading).toBe(false))
      expect(result.current.unavailable).toBe(false)
      unmount()
    }
  })
})
