import { render, screen, within, fireEvent, renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { FleetPerformance, useFleetPerf } from './FleetPerformance'
import type { KnightSessionStats } from '../../hooks/useKnightSession'
import type { Knight } from '../../hooks/useFleet'

const load = vi.hoisted(() => vi.fn(async () => ({})))
vi.mock('../../hooks/useSessionStats', () => ({
  useSessionStats: () => ({ stats: {}, load }),
}))

const session = (cost: number | undefined, toolCalls: number, total: number) => ({
  sessionId: 's', userMessages: 1, assistantMessages: 1, totalMessages: 2,
  toolCalls, tokens: { input: 0, output: 0, total },
  cost: cost as number,
})

const stats = (name: string, s: ReturnType<typeof session> | null | undefined) =>
  [name, { supported: true, session: s } as KnightSessionStats] as const

function renderPerf(entries: ReadonlyArray<readonly [string, KnightSessionStats]>) {
  const all = Object.fromEntries(entries)
  return render(<FleetPerformance allKnightStats={all} />)
}

// The filled part of each row's bar, in list order.
function barWidths(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll<HTMLElement>('.rounded-full.transition-all'))
    .map(el => el.style.width)
}

describe('FleetPerformance: rendering', () => {
  it('renders nothing when there are no knight stats', () => {
    const { container } = renderPerf([])
    expect(container).toBeEmptyDOMElement()
    expect(screen.queryByText(/Fleet Performance Comparison/)).toBeNull()
  })

  it('shows the heading once there is at least one knight', () => {
    renderPerf([stats('galahad', session(1, 1, 1))])
    expect(screen.getByText(/Fleet Performance Comparison/)).toBeInTheDocument()
  })

  it('lists knights by session cost, highest first, with tools and tokens', () => {
    const { container } = renderPerf([
      stats('beta', session(1.25, 2, 500)),
      stats('alpha', session(3.5, 4, 1500)),
      stats('gamma', session(0, 0, 0)),
    ])
    const rows = Array.from(container.querySelectorAll('.space-y-2 > div'))
    expect(rows.map(r => r.querySelector('span')?.textContent)).toEqual(
      ['🤖 alpha', '🤖 beta', '🤖 gamma'],
    )
    expect(within(rows[0] as HTMLElement).getByText(/\$3\.50 · 4 tools · 1,500 tokens/)).toBeInTheDocument()
    expect(within(rows[1] as HTMLElement).getByText(/\$1\.25 · 2 tools · 500 tokens/)).toBeInTheDocument()
  })

  it('omits knights without a session and shows a missing cost as zero', () => {
    const { container } = renderPerf([
      stats('alpha', session(2, 1, 10)),
      stats('idle', null),
      stats('uncosted', session(undefined, 0, 0)),
    ])
    const names = Array.from(container.querySelectorAll('.space-y-2 > div > span.w-24'))
      .map(s => s.textContent)
    expect(names).toEqual(['🤖 alpha', '🤖 uncosted'])
    expect(screen.getByText(/\$0\.0000 · 0 tools · 0 tokens/)).toBeInTheDocument()
  })

  it('does not crash on an entry without a session when sizing the bars', () => {
    const { container } = renderPerf([
      stats('alpha', session(2, 1, 10)),
      stats('idle', undefined),
    ])
    expect(screen.getByText('🤖 alpha')).toBeInTheDocument()
    expect(barWidths(container)).toEqual(['100%'])
  })
})

describe('FleetPerformance: bar widths', () => {
  it('scales each bar to the most expensive knight', () => {
    const { container } = renderPerf([
      stats('alpha', session(4, 0, 0)),
      stats('beta', session(1, 0, 0)),
      stats('gamma', session(2, 0, 0)),
    ])
    expect(barWidths(container)).toEqual(['100%', '50%', '25%'])
  })

  it('sizes against the largest cost even when that knight is listed last', () => {
    const { container } = renderPerf([
      stats('small', session(0.5, 0, 0)),
      stats('big', session(2, 0, 0)),
    ])
    expect(barWidths(container)).toEqual(['100%', '25%'])
  })

  it('draws zero-width bars when every knight cost nothing', () => {
    const { container } = renderPerf([
      stats('alpha', session(0, 0, 0)),
      stats('beta', session(0, 0, 0)),
    ])
    expect(barWidths(container)).toEqual(['0%', '0%'])
  })
})

describe('useFleetPerf', () => {
  beforeEach(() => { load.mockClear() })

  const knight = (name: string) => ({ name } as Knight)

  it('is hidden until the comparison is requested', () => {
    const { result } = renderHook(() => useFleetPerf([knight('alpha')]))
    expect(result.current.showFleetPerf).toBe(false)
  })

  it('shows the comparison and replaces the stats with the current fleet on request', async () => {
    const { result } = renderHook(() => useFleetPerf([knight('alpha'), knight('beta')]))
    await act(async () => { await result.current.fetchFleetPerf() })
    expect(result.current.showFleetPerf).toBe(true)
    expect(load).toHaveBeenCalledWith(['alpha', 'beta'], { replace: true })
  })

  it('requests the knights that are current at the time of the request, not the first render', async () => {
    const { result, rerender } = renderHook(
      ({ knights }) => useFleetPerf(knights),
      { initialProps: { knights: [knight('alpha')] } },
    )
    rerender({ knights: [knight('alpha'), knight('gamma')] })
    await act(async () => { await result.current.fetchFleetPerf() })
    expect(load).toHaveBeenLastCalledWith(['alpha', 'gamma'], { replace: true })
  })
})
