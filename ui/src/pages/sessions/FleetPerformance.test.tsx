import { render, screen, within, renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { FleetPerformance, useFleetPerf } from './FleetPerformance'
import type { KnightSessionStats } from '../../hooks/useKnightSession'
import type { Knight } from '../../hooks/useFleet'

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
  afterEach(() => { vi.unstubAllGlobals() })

  const knight = (name: string) => ({ name } as Knight)

  // Session stats answer for every knight the page asks about.
  function stubStatsApi() {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ session: session(1, 1, 1) }), {
        headers: { 'Content-Type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  it('is hidden and requests nothing until the comparison is requested', () => {
    const fetchMock = stubStatsApi()
    const { result } = renderHook(() => useFleetPerf([knight('alpha')]))
    expect(result.current.showFleetPerf).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('shows the comparison with stats for the current fleet only', async () => {
    const fetchMock = stubStatsApi()
    const { result, rerender } = renderHook(
      ({ knights }) => useFleetPerf(knights),
      { initialProps: { knights: [knight('alpha'), knight('beta')] } },
    )
    await act(async () => { await result.current.fetchFleetPerf() })
    expect(result.current.showFleetPerf).toBe(true)
    expect(Object.keys(result.current.allKnightStats).sort()).toEqual(['alpha', 'beta'])

    // The fleet changes: the next request asks for the new fleet and replaces the old stats.
    rerender({ knights: [knight('gamma')] })
    await act(async () => { await result.current.fetchFleetPerf() })
    expect(Object.keys(result.current.allKnightStats)).toEqual(['gamma'])
    expect(fetchMock.mock.calls.map(c => String(c[0]))).toContain('/api/fleet/gamma/session?type=stats')
  })
})
