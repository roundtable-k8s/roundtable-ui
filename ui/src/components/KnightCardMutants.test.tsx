import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { KnightCard } from './KnightCard'
import type { Knight } from '../hooks/useFleet'
import type { CardEntry } from '../lib/cards'
import { galahadCard } from '../test/fixtures/cards'

const base: Knight = {
  name: 'galahad',
  domain: 'security',
  status: 'online',
  ready: true,
  restarts: 0,
  age: '2h 15m',
  image: 'knight:latest',
  labels: {},
  phase: 'Ready',
  runtime: 'deployment',
}

const bare: Knight = { ...base, runtime: undefined, phase: undefined }

const withStats = (stats: unknown, live = true): CardEntry => ({ ...galahadCard, live, stats })

describe('KnightCard card state badge', () => {
  it('explains the live badge on hover', () => {
    render(<KnightCard knight={base} card={galahadCard} />)
    expect(screen.getByTestId('card-state')).toHaveAttribute('title', 'Answering on NATS')
  })

  it('explains the not-live badge on hover', () => {
    render(<KnightCard knight={base} card={withStats(null, false)} />)
    expect(screen.getByTestId('card-state')).toHaveAttribute('title', 'No running pod answered')
  })

  it('shows no load for a pod that is not live, even with stale stats', () => {
    render(<KnightCard knight={base} card={withStats({ activeTasks: 2, maxConcurrentTasks: 4 }, false)} />)
    expect(screen.getByTestId('card-state').textContent).toBe('not live')
  })

  it('shows the active count alone when no maximum is known', () => {
    render(<KnightCard knight={base} card={withStats({ activeTasks: 2 })} />)
    expect(screen.getByTestId('card-state').textContent).toBe('live· 2')
  })

  it('falls back to the knight concurrency for the maximum', () => {
    render(<KnightCard knight={{ ...base, concurrency: 5 }} card={withStats({ activeTasks: 2 })} />)
    expect(screen.getByTestId('card-state').textContent).toBe('live· 2/5')
  })
})

describe('KnightCard success sparkline geometry', () => {
  const trend = (rates: (number | null)[]) => {
    const { container } = render(<KnightCard knight={base} successTrend={rates} />)
    const root = container.querySelector('[data-testid="knight-success-trend"]') as HTMLElement
    return {
      root,
      svg: root.querySelector('svg') as SVGElement,
      paths: Array.from(root.querySelectorAll('path')).map(p => p.getAttribute('d')),
      dots: Array.from(root.querySelectorAll('circle')).map(c => [c.getAttribute('cx'), c.getAttribute('cy')]),
    }
  }

  it('maps days to x and rates to y inside a 70x14 box', () => {
    const t = trend([0, 0.5, 1])
    expect(t.svg).toHaveAttribute('viewBox', '0 0 70 14')
    expect(t.paths).toEqual(['M0.0 13.0 L35.0 7.0 L70.0 1.0'])
    expect(t.dots).toEqual([])
  })

  it('spaces days evenly over the whole width', () => {
    expect(trend([0, 0.5, 1, 1, 1]).paths).toEqual(['M0.0 13.0 L17.5 7.0 L35.0 1.0 L52.5 1.0 L70.0 1.0'])
  })

  it('draws a lone day as a dot in the middle', () => {
    const t = trend([1])
    expect(t.paths).toEqual([])
    expect(t.dots).toEqual([['35', '1']])
  })

  it('draws an isolated day between gaps as a dot, not a line', () => {
    const t = trend([null, 0.5, null])
    expect(t.paths).toEqual([])
    expect(t.dots).toEqual([['35', '7']])
  })

  it('dots a day before a gap but not the first day of a run', () => {
    const t = trend([0.5, null, 1, 1])
    expect(t.dots).toEqual([['0', '7']])
    expect(t.paths).toEqual(['M46.7 1.0 L70.0 1.0'])
  })

  it('dots a day after a gap', () => {
    const t = trend([1, 1, null, 0.5])
    expect(t.paths).toEqual(['M0.0 1.0 L23.3 1.0'])
    expect(t.dots).toEqual([['70', '7']])
  })

  it('splits the line into separate paths at a gap', () => {
    expect(trend([0, 1, null, 1, 0]).paths).toEqual(['M0.0 13.0 L17.5 1.0', 'M52.5 1.0 L70.0 13.0'])
  })

  it('shows a dash for the latest rate when no day has data', () => {
    expect(trend([null, null]).root).toHaveTextContent('7d success—')
  })
})

describe('KnightCard model short name', () => {
  const model = (m: string) => {
    const { unmount } = render(<KnightCard knight={{ ...base, model: m }} />)
    const text = screen.getByTestId('knight-model').textContent
    unmount()
    return text
  }
  it('strips the claude- prefix and the date', () => {
    expect(model('claude-sonnet-4-20250514')).toBe('sonnet-4')
  })
  it('finds the name when there is no claude- prefix', () => {
    expect(model('gpt-4o')).toBe('gpt-4')
    expect(model('anthropic/sonnet-4')).toBe('sonnet-4')
  })
  it('keeps every digit of the version', () => {
    expect(model('claude-sonnet-45')).toBe('sonnet-45')
  })
  it('keeps a word suffix', () => {
    expect(model('claude-opus-4-fast')).toBe('opus-4-fast')
  })
  it('matches regardless of case', () => {
    expect(model('Claude-Sonnet-4')).toBe('Sonnet-4')
  })
  it('falls back to the last path part, two words at most', () => {
    expect(model('org/my-cool-model')).toBe('my-cool')
    expect(model('mistral')).toBe('mistral')
  })
  it('shows no model chip without a model', () => {
    render(<KnightCard knight={bare} />)
    expect(screen.queryByTestId('knight-model')).toBeNull()
  })
  it('shows the model chip in a span', () => {
    render(<KnightCard knight={{ ...base, model: 'claude-sonnet-4-1' }} />)
    expect(screen.getByText('sonnet-4').tagName).toBe('SPAN')
  })
})

describe('KnightCard success tile', () => {
  it('needs both counts', () => {
    const { rerender } = render(<KnightCard knight={{ ...base, tasksCompleted: 5 }} />)
    expect(screen.queryByText('success')).toBeNull()
    rerender(<KnightCard knight={{ ...base, tasksFailed: 5 }} />)
    expect(screen.queryByText('success')).toBeNull()
  })
  it('shows 50% for equal counts and 0% when only failures', () => {
    const { rerender } = render(<KnightCard knight={{ ...base, tasksCompleted: 5, tasksFailed: 5 }} />)
    expect(screen.getByText('50%')).toBeInTheDocument()
    rerender(<KnightCard knight={{ ...base, tasksCompleted: 0, tasksFailed: 5 }} />)
    expect(screen.getByText('0%')).toBeInTheDocument()
  })
  it('shows no success tile when nothing has finished', () => {
    render(<KnightCard knight={{ ...base, tasksCompleted: 0, tasksFailed: 0 }} />)
    expect(screen.queryByText('success')).toBeNull()
    expect(screen.queryByText('NaN%')).toBeNull()
  })
})

describe('KnightCard runtime badge', () => {
  it('shows the runtime in its own badge', () => {
    render(<KnightCard knight={base} />)
    expect(screen.getByText('deployment').tagName).toBe('SPAN')
  })
  it('shows no badge without a runtime', () => {
    render(<KnightCard knight={bare} />)
    expect(screen.getByTestId('knight-badges').childElementCount).toBe(0)
  })
})

describe('KnightCard description and replicas', () => {
  it('shows the description as a titled paragraph', () => {
    render(<KnightCard knight={base} card={galahadCard} />)
    const p = screen.getByText('Security analyst: CVE triage and the daily security brief.')
    expect(p.tagName).toBe('P')
    expect(p).toHaveAttribute('title', 'Security analyst: CVE triage and the daily security brief.')
  })
  it('shows no description paragraph without a card', () => {
    render(<KnightCard knight={bare} />)
    expect(screen.queryByTestId('knight-description')).toBeNull()
  })

  const pod = { name: 'p1', phase: 'Running', ready: true, restarts: 0, age: '1h', draining: false }
  const scaling = { autoscaled: true, minReplicas: 0, maxReplicas: 3, currentReplicas: 1, readyReplicas: 1 }
  it('shows replicas for pods alone and for scaling alone', () => {
    const { rerender } = render(<KnightCard knight={{ ...base, pods: [pod] }} />)
    expect(screen.getByTestId('replicas')).toBeInTheDocument()
    rerender(<KnightCard knight={{ ...base, scaling }} />)
    expect(screen.getByTestId('replicas')).toBeInTheDocument()
  })
  it('leaves out the replicas block with neither', () => {
    render(<KnightCard knight={bare} />)
    expect(screen.queryByTestId('replicas')).toBeNull()
    expect(screen.queryByTestId('knight-replicas')).toBeNull()
  })
})

describe('KnightCard activity bars', () => {
  it('draws five bars when there is no history', () => {
    render(<KnightCard knight={base} activity={{ recent: 0, lastActive: null, busy: false }} />)
    expect(screen.getByTestId('activity-bars').children).toHaveLength(5)
  })
})

describe('KnightCard performance tiles', () => {
  it('shows no metrics block with neither counts nor cost', () => {
    render(<KnightCard knight={bare} />)
    expect(screen.queryByText('completed')).toBeNull()
    expect(screen.queryByText('cost')).toBeNull()
  })

  it('shows the completed tile alone, with a zero count', () => {
    render(<KnightCard knight={{ ...bare, tasksCompleted: 0 }} />)
    expect(screen.getByText('completed')).toBeInTheDocument()
    expect(screen.queryByText('cost')).toBeNull()
  })

  it('shows the cost tile alone, without a completed tile', () => {
    render(<KnightCard knight={{ ...bare, totalCost: '3.50' }} />)
    expect(screen.getByText('cost')).toBeInTheDocument()
    expect(screen.getByText('3.50')).toBeInTheDocument()
    expect(screen.queryByText('completed')).toBeNull()
  })
})

describe('KnightCard source comments', () => {
  it('renders no mutation-testing comment as text', () => {
    const { container } = render(
      <KnightCard
        knight={{ ...base, tasksCompleted: 3, tasksFailed: 1 }}
        card={galahadCard}
        activity={{ recent: 1, lastActive: null, busy: true, sparkline: [0.2, 0.4] }}
      />,
    )
    expect(container.textContent).not.toContain('Stryker')
  })
})

describe('KnightCard table badge and label', () => {
  it('labels the card with the knight name', () => {
    render(<KnightCard knight={base} />)
    expect(screen.getByLabelText('Open galahad details')).toBeInTheDocument()
  })

  it('shows the table badge only when showTable is set', () => {
    const { rerender } = render(<KnightCard knight={{ ...base, table: 'main' }} showTable />)
    expect(screen.getByTestId('table-badge')).toHaveTextContent('main')
    rerender(<KnightCard knight={{ ...base, table: 'main' }} />)
    expect(screen.queryByTestId('table-badge')).not.toBeInTheDocument()
  })
})
