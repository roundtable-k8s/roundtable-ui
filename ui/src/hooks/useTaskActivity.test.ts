import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useTaskActivity } from './useTaskActivity'
import { initialActivityState } from '../lib/activity'

// useTaskActivity rides the shared WebSocket, not a polled endpoint, so it keeps its own effects.
let connected = true
let listener: ((data: unknown) => void) | null = null
const send = vi.fn(() => true)
const off = vi.fn()
const subscribeTopic = vi.fn((_t: string, fn: (d: unknown) => void) => {
  listener = fn
  return () => { off(); listener = null }
})
vi.mock('./useWebSocket', () => ({
  useWebSocket: () => ({ connected, send, subscribeTopic }),
}))

const ev = (taskId: string, seq: number, type = 'tool.started') => ({ v: 1, type, seq, taskId })
const push = (data: unknown) => act(() => listener!(data))

beforeEach(() => {
  connected = true
  listener = null
  send.mockClear()
  off.mockClear()
  subscribeTopic.mockClear()
})

describe('useTaskActivity', () => {
  it('subscribes and applies the backlog and live events', () => {
    const { result } = renderHook(() => useTaskActivity('t1'))
    expect(result.current).toEqual(initialActivityState)
    expect(subscribeTopic).toHaveBeenCalledWith('activity', expect.any(Function))
    expect(send).toHaveBeenCalledWith({ subscribe: 'activity', taskId: 't1' })

    push({ op: 'backlog', taskId: 't1', events: [ev('t1', 1)] })
    expect(result.current.loaded).toBe(true)
    expect(result.current.events.map((e) => e.seq)).toEqual([1])

    push({ op: 'event', taskId: 't1', event: ev('t1', 2, 'task.finished') })
    expect(result.current.events.map((e) => e.seq)).toEqual([1, 2])
    expect(result.current.finished).toBe(true)
  })

  it('ignores messages for another task', () => {
    const { result } = renderHook(() => useTaskActivity('t1'))
    push({ op: 'backlog', taskId: 'other', events: [ev('other', 1)] })
    expect(result.current).toEqual(initialActivityState)
  })

  it('surfaces a stream error', () => {
    const { result } = renderHook(() => useTaskActivity('t1'))
    push({ op: 'error', taskId: 't1', error: 'no such task' })
    expect(result.current.error).toBe('no such task')
  })

  it('does nothing without a task id', () => {
    const { result } = renderHook(() => useTaskActivity(null))
    expect(subscribeTopic).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    expect(result.current).toEqual(initialActivityState)
  })

  it('waits for the socket before subscribing', () => {
    connected = false
    const { rerender } = renderHook(() => useTaskActivity('t1'))
    expect(send).not.toHaveBeenCalled()
    connected = true
    rerender()
    expect(send).toHaveBeenCalledWith({ subscribe: 'activity', taskId: 't1' })
  })

  it('resets and resubscribes when the task changes', () => {
    const { result, rerender } = renderHook(({ id }) => useTaskActivity(id), { initialProps: { id: 't1' } })
    push({ op: 'backlog', taskId: 't1', events: [ev('t1', 1)] })
    expect(result.current.events).toHaveLength(1)

    rerender({ id: 't2' })
    expect(send).toHaveBeenCalledWith({ unsubscribe: 'activity', taskId: 't1' })
    expect(send).toHaveBeenLastCalledWith({ subscribe: 'activity', taskId: 't2' })
    expect(result.current).toEqual(initialActivityState)
  })

  it('unsubscribes and stops listening on unmount', () => {
    const { unmount } = renderHook(() => useTaskActivity('t1'))
    unmount()
    expect(send).toHaveBeenLastCalledWith({ unsubscribe: 'activity', taskId: 't1' })
    expect(off).toHaveBeenCalled()
  })
})
