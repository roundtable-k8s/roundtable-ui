import { describe, it, expect, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useTaskNotifications } from './useTaskNotifications'
import type { NatsEvent } from './useWebSocket'
import { KNIGHT_CONFIG } from '../lib/knights'
import { formatCost } from '../lib/format'

let seq = 0
function makeResult(live: boolean, success = true): NatsEvent {
  seq++
  return {
    type: 'result',
    subject: `fleet-a.results.task-${seq}`,
    data: { task_id: `task-${seq}`, knight: 'Galahad', success, cost: 0.01 },
    timestamp: `2026-06-10T12:00:${String(seq % 60).padStart(2, '0')}.${seq}Z`,
    live,
  }
}

describe('useTaskNotifications', () => {
  it('toasts live result events exactly once', () => {
    const addToast = vi.fn()
    const live = makeResult(true)
    const { rerender } = renderHook(
      ({ events }: { events: NatsEvent[] }) => useTaskNotifications(events, addToast),
      { initialProps: { events: [] as NatsEvent[] } },
    )

    rerender({ events: [live] })
    expect(addToast).toHaveBeenCalledTimes(1)
    expect(addToast.mock.calls[0][0]).toContain('Galahad')

    // Same array again — no duplicate toast
    rerender({ events: [live] })
    expect(addToast).toHaveBeenCalledTimes(1)
  })

  it('does not toast seeded history events (no live flag)', () => {
    const addToast = vi.fn()
    const history = Array.from({ length: 50 }, () => makeResult(false))
    history.forEach((h) => delete h.live)

    const { rerender } = renderHook(
      ({ events }: { events: NatsEvent[] }) => useTaskNotifications(events, addToast),
      { initialProps: { events: [] as NatsEvent[] } },
    )
    rerender({ events: history })
    expect(addToast).not.toHaveBeenCalled()
  })

  it('keeps toasting when the feed is at its cap (constant length)', () => {
    const addToast = vi.fn()
    const feed = Array.from({ length: 200 }, () => makeResult(true))

    const { rerender } = renderHook(
      ({ events }: { events: NatsEvent[] }) => useTaskNotifications(events, addToast),
      { initialProps: { events: feed } },
    )
    expect(addToast).toHaveBeenCalledTimes(200)
    addToast.mockClear()

    // New event prepended, oldest dropped — length unchanged at 200
    const next = [makeResult(true), ...feed.slice(0, 199)]
    rerender({ events: next })
    expect(addToast).toHaveBeenCalledTimes(1)
  })

  it('shows the failure reason from the result field', () => {
    const addToast = vi.fn()
    const failed = makeResult(true, false)
    ;(failed.data as Record<string, unknown>).result = 'Task failed: model timeout'

    const { rerender } = renderHook(
      ({ events }: { events: NatsEvent[] }) => useTaskNotifications(events, addToast),
      { initialProps: { events: [] as NatsEvent[] } },
    )
    rerender({ events: [failed] })
    expect(addToast).toHaveBeenCalledWith(expect.stringContaining('Task failed: model timeout'), 'error')
  })

  it('toasts a success with the knight, domain and formatted cost', () => {
    const addToast = vi.fn()
    const { rerender } = renderHook(
      ({ events }: { events: NatsEvent[] }) => useTaskNotifications(events, addToast),
      { initialProps: { events: [] as NatsEvent[] } },
    )
    rerender({ events: [makeResult(true, true)] })
    const galahad = KNIGHT_CONFIG.galahad
    expect(addToast).toHaveBeenCalledWith(
      `${galahad.emoji} Galahad completed a ${galahad.domain} task (${formatCost(0.01)})`,
      'success',
    )
  })

  it('omits the cost when the result has no cost', () => {
    const addToast = vi.fn()
    const { rerender } = renderHook(
      ({ events }: { events: NatsEvent[] }) => useTaskNotifications(events, addToast),
      { initialProps: { events: [] as NatsEvent[] } },
    )
    rerender({ events: [resultWith({ knight: 'Galahad', success: true })] })
    expect(addToast).toHaveBeenCalledWith(
      `${KNIGHT_CONFIG.galahad.emoji} Galahad completed a security task`,
      'success',
    )
  })

  it('omits the cost when the cost is not a number', () => {
    const addToast = vi.fn()
    const { rerender } = renderHook(
      ({ events }: { events: NatsEvent[] }) => useTaskNotifications(events, addToast),
      { initialProps: { events: [] as NatsEvent[] } },
    )
    rerender({ events: [resultWith({ knight: 'Galahad', success: true, cost: '0.5' })] })
    expect(addToast).toHaveBeenCalledWith(
      `${KNIGHT_CONFIG.galahad.emoji} Galahad completed a security task`,
      'success',
    )
  })

  it('names an unknown knight when the result has no knight', () => {
    const addToast = vi.fn()
    const { rerender } = renderHook(
      ({ events }: { events: NatsEvent[] }) => useTaskNotifications(events, addToast),
      { initialProps: { events: [] as NatsEvent[] } },
    )
    rerender({ events: [resultWith({ success: true })] })
    expect(addToast).toHaveBeenCalledWith('🤖 Unknown knight completed a task', 'success')
  })

  it('ignores live events that are not results', () => {
    const addToast = vi.fn()
    const task = { ...makeResult(true), type: 'task' as const }
    const { rerender } = renderHook(
      ({ events }: { events: NatsEvent[] }) => useTaskNotifications(events, addToast),
      { initialProps: { events: [] as NatsEvent[] } },
    )
    rerender({ events: [task] })
    expect(addToast).not.toHaveBeenCalled()
  })

  describe('seen-event cap', () => {
    function feed(n: number): NatsEvent[] {
      return Array.from({ length: n }, () => makeResult(true))
    }

    it('does not forget any event at exactly the cap', () => {
      const addToast = vi.fn()
      const events = feed(1000)
      const { rerender } = renderHook(
        ({ events }: { events: NatsEvent[] }) => useTaskNotifications(events, addToast),
        { initialProps: { events: [] as NatsEvent[] } },
      )
      rerender({ events })
      expect(addToast).toHaveBeenCalledTimes(1000)
      addToast.mockClear()

      rerender({ events: [events[0]] })
      expect(addToast).not.toHaveBeenCalled()
    })

    it('forgets the oldest event once the cap is passed', () => {
      const addToast = vi.fn()
      const events = feed(1001)
      const { rerender } = renderHook(
        ({ events }: { events: NatsEvent[] }) => useTaskNotifications(events, addToast),
        { initialProps: { events: [] as NatsEvent[] } },
      )
      rerender({ events })
      expect(addToast).toHaveBeenCalledTimes(1001)
      addToast.mockClear()

      // The oldest key was trimmed, so the same event is treated as new
      rerender({ events: [events[0]] })
      expect(addToast).toHaveBeenCalledTimes(1)
      expect(addToast.mock.calls[0][0]).toContain('Galahad')
    })

    it('keeps the newest events when trimming', () => {
      const addToast = vi.fn()
      const events = feed(1001)
      const { rerender } = renderHook(
        ({ events }: { events: NatsEvent[] }) => useTaskNotifications(events, addToast),
        { initialProps: { events: [] as NatsEvent[] } },
      )
      rerender({ events })
      addToast.mockClear()

      rerender({ events: [events[1000]] })
      expect(addToast).not.toHaveBeenCalled()
    })
  })
})

function resultWith(data: Record<string, unknown>): NatsEvent {
  seq++
  return {
    type: 'result',
    subject: `fleet-a.results.task-${seq}`,
    data: { task_id: `task-${seq}`, ...data },
    timestamp: `2026-06-10T13:00:00.${seq}Z`,
    live: true,
  }
}
