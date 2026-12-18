import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { KnightStatsBar } from './KnightStatsBar'
import type { KnightSessionStats } from '../../hooks/useKnightSession'
import type { Knight } from '../../hooks/useFleet'

const knight = (over: Partial<Knight>): Knight => ({
  name: 'galahad', domain: 'security', status: 'Running', ready: true, restarts: 0, age: '1d', ...over,
} as Knight)

const session = {
  sessionId: 's1', userMessages: 2, assistantMessages: 3, toolCalls: 7,
  totalMessages: 5, tokens: { input: 1000, output: 2500, total: 3500 }, cost: 0.1234,
}

function renderBar(over: Partial<Parameters<typeof KnightStatsBar>[0]> = {}) {
  const props = {
    stats: { supported: true, session } as KnightSessionStats,
    selectedKnight: 'galahad',
    knights: [knight({})],
    config: null,
    onFleetComparison: vi.fn(),
    ...over,
  }
  render(<KnightStatsBar {...props} />)
  return props
}

describe('KnightStatsBar: session totals', () => {
  it('shows message, tool call, token and cost totals from the session', () => {
    renderBar()
    expect(screen.getByText('5')).toBeInTheDocument()
    expect(screen.getByText('7')).toBeInTheDocument()
    expect(screen.getByText('3,500')).toBeInTheDocument()
    expect(screen.getByText('$0.12')).toBeInTheDocument()
  })

  it('calls onFleetComparison when the Fleet Comparison button is clicked', () => {
    const props = renderBar()
    fireEvent.click(screen.getByRole('button', { name: /Fleet Comparison/ }))
    expect(props.onFleetComparison).toHaveBeenCalledTimes(1)
  })

  it('renders nothing when there are no stats yet', () => {
    const { container } = render(
      <KnightStatsBar stats={null} selectedKnight="galahad" knights={[]} config={null} onFleetComparison={() => {}} />,
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('renders no totals when the session is null', () => {
    renderBar({ stats: { supported: true, session: null } })
    expect(screen.queryByText('Fleet Comparison')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Fleet Comparison/ })).not.toBeInTheDocument()
  })
})

describe('KnightStatsBar: unsupported knight', () => {
  it('shows the unsupported notice and hides the totals', () => {
    renderBar({ stats: { supported: false, session } })
    expect(screen.getByText(/does not support session introspection/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Fleet Comparison/ })).not.toBeInTheDocument()
    expect(screen.queryByText('$0.12')).not.toBeInTheDocument()
  })

  it('does not show the notice for a supported knight', () => {
    renderBar()
    expect(screen.queryByText(/does not support session introspection/)).not.toBeInTheDocument()
  })

  it('shows the emoji, name, domain and status from the fleet when config is known', () => {
    renderBar({
      stats: { supported: false },
      config: { emoji: '⚔️' },
      knights: [knight({ domain: 'security', status: 'Running' })],
    })
    expect(screen.getByText(/galahad/)).toBeInTheDocument()
    expect(screen.getByText(/Domain: security/)).toBeInTheDocument()
    expect(screen.getByText(/Status: Running/)).toBeInTheDocument()
  })

  it('falls back to unknown domain and status when the knight is not in the fleet', () => {
    renderBar({
      stats: { supported: false },
      config: { emoji: '⚔️' },
      knights: [knight({ name: 'lancelot', domain: 'ops', status: 'Running' })],
    })
    expect(screen.getByText(/Domain: unknown/)).toBeInTheDocument()
    expect(screen.getByText(/Status: unknown/)).toBeInTheDocument()
    expect(screen.queryByText('ops')).not.toBeInTheDocument()
  })

  it('shows no fleet details when config is null', () => {
    renderBar({ stats: { supported: false }, config: null })
    expect(screen.getByText(/does not support session introspection/)).toBeInTheDocument()
    expect(screen.queryByText(/Domain:/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Status:/)).not.toBeInTheDocument()
  })
})

describe('KnightStatsBar: per-pod breakdown', () => {
  const pod = (over: Record<string, unknown>) => ({ pod: 'galahad-0', ok: true, stats: { session: { totalMessages: 4, cost: 0.5 }, runtime: { activeTasks: 1 } }, ...over })

  it('is hidden for a single pod', () => {
    renderBar({ stats: { supported: true, session, pods: [pod({})] as never, podCount: 1, respondedPods: 1 } })
    expect(screen.queryByLabelText('Per-pod breakdown')).not.toBeInTheDocument()
  })

  it('lists each pod with its messages, cost and active tasks', () => {
    renderBar({
      stats: {
        supported: true, session, podCount: 2, respondedPods: 2,
        pods: [pod({ pod: 'galahad-0' }), pod({ pod: 'galahad-1', stats: { session: { totalMessages: 1, cost: 0.02 }, runtime: { activeTasks: 0 } } })] as never,
      },
    })
    const list = screen.getByLabelText('Per-pod breakdown')
    expect(list).toHaveTextContent('Totals across 2/2 pods:')
    expect(list).toHaveTextContent('galahad-0 · 4 msgs · $0.50 · 1 active')
    expect(list).toHaveTextContent('galahad-1 · 1 msgs · $0.02 · 0 active')
  })

  it('shows the responded count and pod count from the API when given', () => {
    renderBar({
      stats: { supported: true, session, podCount: 3, respondedPods: 1, pods: [pod({}), pod({ pod: 'b', ok: false, error: 'timeout' })] as never },
    })
    expect(screen.getByLabelText('Per-pod breakdown')).toHaveTextContent('Totals across 1/3 pods:')
  })

  it('falls back to the pod list length when counts are missing', () => {
    renderBar({
      stats: { supported: true, session, pods: [pod({}), pod({ pod: 'b' })] as never },
    })
    expect(screen.getByLabelText('Per-pod breakdown')).toHaveTextContent('Totals across 2/2 pods:')
  })

  it('shows zeros for a pod ok but missing its session and runtime stats', () => {
    renderBar({
      stats: { supported: true, session, pods: [pod({ stats: undefined }), pod({ pod: 'b' })] as never },
    })
    const list = screen.getByLabelText('Per-pod breakdown')
    expect(list).toHaveTextContent('galahad-0 · 0 msgs · $0.0000 · 0 active')
  })

  it('shows the error for a failed pod, and "no reply" when it gave none', () => {
    renderBar({
      stats: {
        supported: true, session, podCount: 2, respondedPods: 0,
        pods: [pod({ pod: 'a', ok: false, error: 'timeout', stats: undefined }), pod({ pod: 'b', ok: false, stats: undefined })] as never,
      },
    })
    const list = screen.getByLabelText('Per-pod breakdown')
    expect(list).toHaveTextContent('a · timeout')
    expect(list).toHaveTextContent('b · no reply')
    expect(list).not.toHaveTextContent('msgs')
  })

  it('hides the per-pod breakdown when the session is null', () => {
    renderBar({ stats: { supported: true, session: null, pods: [pod({}), pod({ pod: 'b' })] as never, podCount: 2 } })
    expect(screen.queryByLabelText('Per-pod breakdown')).not.toBeInTheDocument()
  })

  it('is hidden for an unsupported knight even with several pods', () => {
    renderBar({ stats: { supported: false, pods: [pod({}), pod({ pod: 'b' })] as never, podCount: 2 } })
    expect(screen.queryByLabelText('Per-pod breakdown')).not.toBeInTheDocument()
  })
})
