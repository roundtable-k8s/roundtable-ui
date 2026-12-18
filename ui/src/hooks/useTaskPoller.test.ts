import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useTaskPoller } from './useTaskPoller'
import { ApiError } from '../lib/api'

vi.mock('../lib/api', async (orig) => {
  const actual = await orig<typeof import('../lib/api')>()
  return { ...actual, apiGet: vi.fn() }
})
import { apiGet } from '../lib/api'
const get = vi.mocked(apiGet)

interface Item { id: string; done?: boolean }

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
  document.dispatchEvent(new Event('visibilitychange'))
}

// The first poll wait is jittered +-10 % (#628); pin it so one interval is exactly one tick.
let random: ReturnType<typeof vi.spyOn>
beforeEach(() => { vi.useFakeTimers(); random = vi.spyOn(Math, 'random').mockReturnValue(0.5); setHidden(false); get.mockReset() })
afterEach(() => { vi.useRealTimers(); random.mockRestore(); setHidden(false) })

function setup(extra: { maxFailures?: number; giveUpOn404?: boolean } = {}, items: Item[] = [{ id: 'a' }, { id: 'done', done: true }]) {
  const onUpdate = vi.fn()
  const onGiveUp = vi.fn()
  renderHook(() => useTaskPoller<Item, { v: number }>({
    items, idOf: (i) => i.id, isDone: (i) => !!i.done,
    fetchUrl: (i) => `/t/${i.id}`, onUpdate, onGiveUp, ...extra,
  }))
  return { onUpdate, onGiveUp }
}

describe('useTaskPoller', () => {
  it('polls only not-done items and reports successes', async () => {
    get.mockResolvedValue({ v: 1 })
    const { onUpdate } = setup()
    await vi.advanceTimersByTimeAsync(2000)
    expect(get).toHaveBeenCalledTimes(1)
    expect(get.mock.calls[0][0]).toBe('/t/a')
    expect(onUpdate).toHaveBeenCalledWith('a', { v: 1 })
  })

  it('gives up after five consecutive failures, resetting on success', async () => {
    get.mockRejectedValue(new Error('boom'))
    const { onGiveUp } = setup()
    await vi.advanceTimersByTimeAsync(2000 * 4)
    expect(onGiveUp).not.toHaveBeenCalled()
    get.mockResolvedValueOnce({ v: 1 })
    await vi.advanceTimersByTimeAsync(2000)
    await vi.advanceTimersByTimeAsync(2000 * 4)
    expect(onGiveUp).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2000)
    expect(onGiveUp).toHaveBeenCalledTimes(1)
    expect(onGiveUp.mock.calls[0][0]).toBe('a')
  })

  it('gives up immediately on 404 with giveUpOn404', async () => {
    get.mockRejectedValue(new ApiError(404, 'nope'))
    const { onGiveUp } = setup({ giveUpOn404: true, maxFailures: Infinity })
    await vi.advanceTimersByTimeAsync(2000)
    expect(onGiveUp).toHaveBeenCalledTimes(1)
  })

  it('keeps retrying other errors when maxFailures is Infinity', async () => {
    get.mockRejectedValue(new Error('boom'))
    const { onGiveUp } = setup({ giveUpOn404: true, maxFailures: Infinity })
    await vi.advanceTimersByTimeAsync(2000 * 20)
    expect(onGiveUp).not.toHaveBeenCalled()
  })

  it('does not poll while the tab is hidden', async () => {
    get.mockResolvedValue({ v: 1 })
    setHidden(true)
    setup()
    await vi.advanceTimersByTimeAsync(10000)
    expect(get).not.toHaveBeenCalled()
  })

  describe('mutation coverage', () => {
    // Same as setup(), but keeps the rerender handle and lets a test pass onGiveUp as undefined.
    function mount(items: Item[], extra: { maxFailures?: number; giveUpOn404?: boolean; onGiveUp?: (id: string, e: unknown) => void } = {}) {
      const onUpdate = vi.fn()
      const hook = renderHook(({ items: list }: { items: Item[] }) => useTaskPoller<Item, { v: number }>({
        items: list, idOf: (i) => i.id, isDone: (i) => !!i.done,
        fetchUrl: (i) => `/t/${i.id}`, onUpdate, ...extra,
      }), { initialProps: { items } })
      return { ...hook, onUpdate, rerender: (next: Item[]) => hook.rerender({ items: next }) }
    }
    const callsTo = (url: string) => get.mock.calls.filter((c) => c[0] === url).length

    it('does not count a request cut short by hiding the tab as a failure', async () => {
      get.mockImplementation((_url, opts) => new Promise<{ v: number }>((_, reject) => {
        opts?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      }))
      const onGiveUp = vi.fn()
      mount([{ id: 'a' }], { maxFailures: 1, onGiveUp })
      await vi.advanceTimersByTimeAsync(2000)
      expect(get).toHaveBeenCalledTimes(1)
      setHidden(true)
      await vi.advanceTimersByTimeAsync(0)
      expect(onGiveUp).not.toHaveBeenCalled()
    })

    it('backs off after a 5xx response', async () => {
      get.mockRejectedValue(new ApiError(500, 'down'))
      mount([{ id: 'a' }], { maxFailures: Infinity })
      await vi.advanceTimersByTimeAsync(2000) // first poll fails; next one waits 4 s
      await vi.advanceTimersByTimeAsync(2000)
      expect(get).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(2000)
      expect(get).toHaveBeenCalledTimes(2)
    })

    it('backs off when the failing item is not the first one', async () => {
      get.mockImplementation(async (url) => {
        if (url === '/t/bad') throw new ApiError(503, 'down')
        return { v: 1 }
      })
      mount([{ id: 'ok' }, { id: 'bad' }], { maxFailures: Infinity })
      await vi.advanceTimersByTimeAsync(2000)
      await vi.advanceTimersByTimeAsync(2000)
      expect(callsTo('/t/bad')).toBe(1)
      await vi.advanceTimersByTimeAsync(2000)
      expect(callsTo('/t/bad')).toBe(2)
    })

    it('does not give up on a 404 unless giveUpOn404 is set', async () => {
      get.mockRejectedValue(new ApiError(404, 'nope'))
      const onGiveUp = vi.fn()
      mount([{ id: 'a' }], { onGiveUp })
      await vi.advanceTimersByTimeAsync(2000)
      expect(get).toHaveBeenCalledTimes(1)
      expect(onGiveUp).not.toHaveBeenCalled()
    })

    it('with giveUpOn404 keeps retrying API errors other than 404', async () => {
      get.mockRejectedValue(new ApiError(500, 'down'))
      const onGiveUp = vi.fn()
      mount([{ id: 'a' }], { giveUpOn404: true, maxFailures: Infinity, onGiveUp })
      await vi.advanceTimersByTimeAsync(2000 * 20)
      expect(get).toHaveBeenCalled()
      expect(onGiveUp).not.toHaveBeenCalled()
    })

    it('with giveUpOn404 only a real ApiError with status 404 gives up at once', async () => {
      get.mockRejectedValue(Object.assign(new Error('nope'), { status: 404 }))
      const onGiveUp = vi.fn()
      mount([{ id: 'a' }], { giveUpOn404: true, onGiveUp })
      await vi.advanceTimersByTimeAsync(2000)
      expect(get).toHaveBeenCalledTimes(1)
      expect(onGiveUp).not.toHaveBeenCalled()
    })

    it('forgets the failures of an item it gives up on after a 404', async () => {
      for (let i = 0; i < 4; i++) get.mockRejectedValueOnce(new Error('boom'))
      get.mockRejectedValueOnce(new ApiError(404, 'nope'))
      get.mockRejectedValueOnce(new Error('boom'))
      const onGiveUp = vi.fn()
      mount([{ id: 'a' }], { giveUpOn404: true, onGiveUp })
      await vi.advanceTimersByTimeAsync(2000 * 5) // four failures, then the 404
      expect(onGiveUp).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(2000) // one failure after giving up is not a fifth
      expect(onGiveUp).toHaveBeenCalledTimes(1)
    })

    it('starts counting failures again after giving up on five', async () => {
      get.mockRejectedValue(new Error('boom'))
      const onGiveUp = vi.fn()
      mount([{ id: 'a' }], { onGiveUp })
      await vi.advanceTimersByTimeAsync(2000 * 5)
      expect(onGiveUp).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(2000)
      expect(get).toHaveBeenCalledTimes(6)
      expect(onGiveUp).toHaveBeenCalledTimes(1)
    })

    it('gives up without a handler and still backs off after a 5xx', async () => {
      get.mockRejectedValue(new ApiError(500, 'down'))
      mount([{ id: 'a' }], { maxFailures: 1 }) // no onGiveUp
      await vi.advanceTimersByTimeAsync(2000) // fails and gives up; next poll waits 4 s
      await vi.advanceTimersByTimeAsync(3000)
      expect(get).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1000)
      expect(get).toHaveBeenCalledTimes(2)
    })

    it('treats a 404 with no give-up handler as a plain miss', async () => {
      get.mockImplementation((url) => Promise.reject(
        url === '/t/gone' ? new ApiError(404, 'gone') : new ApiError(500, 'down'),
      ))
      mount([{ id: 'gone' }, { id: 'bad' }], { giveUpOn404: true, maxFailures: Infinity })
      await vi.advanceTimersByTimeAsync(2000) // the 500 backs off: next poll at 6 s
      await vi.advanceTimersByTimeAsync(3000)
      expect(callsTo('/t/bad')).toBe(1)
      await vi.advanceTimersByTimeAsync(1000)
      expect(callsTo('/t/bad')).toBe(2)
    })

    it('restarts the timer when the pending items change', async () => {
      get.mockResolvedValue({ v: 1 })
      const { rerender } = mount([{ id: 'a' }])
      await vi.advanceTimersByTimeAsync(1000)
      rerender([{ id: 'a' }, { id: 'c' }])
      await vi.advanceTimersByTimeAsync(1500) // the old timer would have fired at 2 s
      expect(get).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(500)
      expect(get.mock.calls.map((c) => c[0])).toEqual(['/t/a', '/t/c'])
    })

    it('tells apart pending id lists that differ only by separators', async () => {
      get.mockResolvedValue({ v: 1 })
      const { rerender } = mount([{ id: 'ab' }])
      await vi.advanceTimersByTimeAsync(1000)
      rerender([{ id: 'a' }, { id: 'b' }])
      await vi.advanceTimersByTimeAsync(1500)
      expect(get).not.toHaveBeenCalled()
    })
  })
})
