import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import { useNow } from './useNow'

function Clock({ intervalMs }: { intervalMs?: number }) {
  const now = useNow(intervalMs)
  return <span data-testid="now">{now}</span>
}

describe('useNow', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns the current time at mount', () => {
    const before = Date.now()
    render(<Clock />)
    const mounted = Number(screen.getByTestId('now').textContent)
    expect(mounted).toBeGreaterThanOrEqual(before)
    expect(mounted).toBeLessThanOrEqual(Date.now())
  })

  it('moves forward with the clock as the interval fires', () => {
    render(<Clock />)
    const start = Number(screen.getByTestId('now').textContent)

    act(() => {
      vi.advanceTimersByTime(2000) // covers the jittered first tick (at most 1.1 s)
    })

    const later = Number(screen.getByTestId('now').textContent)
    expect(later).toBeGreaterThan(start)
    expect(later).toBeLessThanOrEqual(Date.now())
  })

  it('keeps updating on later ticks', () => {
    render(<Clock intervalMs={500} />)

    act(() => {
      vi.advanceTimersByTime(1200)
    })
    const first = Number(screen.getByTestId('now').textContent)

    act(() => {
      vi.advanceTimersByTime(3000)
    })
    const second = Number(screen.getByTestId('now').textContent)
    expect(second).toBeGreaterThan(first)
    expect(second).toBeLessThanOrEqual(Date.now())
  })
})
