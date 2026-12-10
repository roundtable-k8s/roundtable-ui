import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { KnightCard } from './KnightCard'
import type { Knight } from '../hooks/useFleet'
import { galahadCard, patsyCard } from '../test/fixtures/cards'
import { isolated, notEnforced, optedOut } from '../test/fixtures/isolation'

const mockKnight: Knight = {
  name: 'galahad',
  domain: 'security',
  status: 'online',
  ready: true,
  restarts: 0,
  age: '2h 15m',
  image: 'ghcr.io/roundtable-k8s/knight:latest',
 
  labels: {
    'app.kubernetes.io/name': 'knight',
    'roundtable.io/domain': 'security',
  },
  // CRD fields
  phase: 'Ready',
  model: 'claude-sonnet-4-20250514',
  runtime: 'deployment',
  suspend: false,
  tasksCompleted: 100,
  tasksFailed: 5,
  totalCost: '12.45',
  concurrency: 5,
  taskTimeoutSeconds: 300,
}

describe('KnightCard', () => {
  it('is a tab stop that opens on Enter and Space', async () => {
    const onClick = vi.fn()
    render(<KnightCard knight={mockKnight} onClick={onClick} />)
    await userEvent.tab()
    const card = screen.getByRole('button', { name: /galahad/i })
    expect(card).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard(' ')
    expect(onClick).toHaveBeenCalledTimes(2)
  })

  it('hides the success tile for a knight with no tasks', () => {
    render(<KnightCard knight={{ ...mockKnight, tasksCompleted: 0, tasksFailed: 0 }} />)
    expect(screen.queryByText('success')).toBeNull()
    expect(screen.queryByText('0%')).toBeNull()
  })

  it('renders knight name', () => {
    render(<KnightCard knight={mockKnight} />)
    expect(screen.getByText('galahad')).toBeInTheDocument()
  })

  it('renders knight domain', () => {
    render(<KnightCard knight={mockKnight} />)
    expect(screen.getByText('security')).toBeInTheDocument()
  })

  it('renders knight status', () => {
    render(<KnightCard knight={mockKnight} />)
    expect(screen.getByText('Online')).toBeInTheDocument()
  })

  it('renders ready state', () => {
    render(<KnightCard knight={mockKnight} />)
    // the phase pill is hidden beside 'Online'; only the readiness tile says Ready
    expect(screen.getAllByText('Ready')).toHaveLength(1)
  })

  it('renders not ready state when knight is not ready', () => {
    const notReadyKnight = { ...mockKnight, ready: false }
    render(<KnightCard knight={notReadyKnight} />)
    expect(screen.getByText('Not Ready')).toBeInTheDocument()
  })

  it('renders restart count', () => {
    render(<KnightCard knight={mockKnight} />)
    expect(screen.getByText('0')).toBeInTheDocument()
  })

  it('displays correct emoji for galahad', () => {
    render(<KnightCard knight={mockKnight} />)
    expect(screen.getByText('🛡️')).toBeInTheDocument()
  })

  it('displays correct title for galahad', () => {
    render(<KnightCard knight={mockKnight} />)
    expect(screen.getByText('Security')).toBeInTheDocument()
  })

  it('handles knight with multiple restarts', () => {
    const restartedKnight = { ...mockKnight, restarts: 5 }
    render(<KnightCard knight={restartedKnight} />)
    expect(screen.getByText('5')).toBeInTheDocument()
  })

  it('handles offline status', () => {
    const offlineKnight = { ...mockKnight, status: 'offline' as const }
    render(<KnightCard knight={offlineKnight} />)
    expect(screen.getByText('Offline')).toBeInTheDocument()
  })

  it('handles starting status', () => {
    const startingKnight = { ...mockKnight, status: 'starting' as const }
    render(<KnightCard knight={startingKnight} />)
    expect(screen.getByText('Starting')).toBeInTheDocument()
  })

  it('calls onClick when card is clicked', async () => {
    const user = userEvent.setup()
    const handleClick = vi.fn()
    
    render(<KnightCard knight={mockKnight} onClick={handleClick} />)
    
    await user.click(screen.getByText('galahad'))
    
    expect(handleClick).toHaveBeenCalledTimes(1)
  })

  it('renders different knight configurations correctly', () => {
    const kayKnight: Knight = {
      ...mockKnight,
      name: 'kay',
      domain: 'research',
    }
    
    render(<KnightCard knight={kayKnight} />)
    
    expect(screen.getByText('kay')).toBeInTheDocument()
    expect(screen.getByText('Research')).toBeInTheDocument()
    expect(screen.getByText('📡')).toBeInTheDocument()
  })

  it('handles unknown knight with default config', () => {
    const unknownKnight: Knight = {
      ...mockKnight,
      name: 'unknown-knight',
      domain: 'unknown',
    }
    
    render(<KnightCard knight={unknownKnight} />)
    
    // Knight name appears in the heading
    expect(screen.getAllByText('unknown-knight').length).toBeGreaterThan(0)
    expect(screen.getByText('🤖')).toBeInTheDocument()
  })

  it('shows activity when busy', () => {
    render(
      <KnightCard
        knight={mockKnight}
        activity={{ recent: 0, lastActive: null, busy: true }}
      />
    )
    
    expect(screen.getByText('Working...')).toBeInTheDocument()
  })

  it('shows recent task count', () => {
    render(
      <KnightCard
        knight={mockKnight}
        activity={{ recent: 5, lastActive: null, busy: false }}
      />
    )
    
    expect(screen.getByText('5 tasks recently')).toBeInTheDocument()
  })

  it('shows idle status when no activity', () => {
    render(
      <KnightCard
        knight={mockKnight}
        activity={{ recent: 0, lastActive: null, busy: false }}
      />
    )
    
    expect(screen.getByText('Idle')).toBeInTheDocument()
  })

  it('shows last active time', () => {
    const lastActive = new Date(Date.now() - 5 * 60 * 1000).toISOString() // 5 minutes ago
    
    render(
      <KnightCard
        knight={mockKnight}
        activity={{ recent: 0, lastActive, busy: false }}
      />
    )
    
    expect(screen.getByText(/Last active 5m ago/)).toBeInTheDocument()
  })

  it('renders sparkline when activity data is provided', () => {
    const { container } = render(
      <KnightCard
        knight={mockKnight}
        activity={{ 
          recent: 3, 
          lastActive: null, 
          busy: false,
          sparkline: [0.2, 0.5, 0.8, 0.6, 0.9]
        }}
      />
    )
    
    // Check for sparkline bars
    const sparkline = container.querySelector('.flex.items-end.gap-0\\.5')
    expect(sparkline).toBeInTheDocument()
  })

  it('has correct status indicator colors for online', () => {
    const { container } = render(<KnightCard knight={mockKnight} />)
    const statusIndicator = container.querySelector('.bg-green-500')
    expect(statusIndicator).toBeInTheDocument()
  })

  it('has correct status indicator colors for offline', () => {
    const offlineKnight = { ...mockKnight, status: 'offline' as const }
    const { container } = render(<KnightCard knight={offlineKnight} />)
    const statusIndicator = container.querySelector('.bg-red-500')
    expect(statusIndicator).toBeInTheDocument()
  })

  it('has correct status indicator colors for starting', () => {
    const startingKnight = { ...mockKnight, status: 'starting' as const }
    const { container } = render(<KnightCard knight={startingKnight} />)
    const statusIndicator = container.querySelector('.bg-yellow-500')
    expect(statusIndicator).toBeInTheDocument()
  })

  it('displays inspect arrow', () => {
    render(<KnightCard knight={mockKnight} />)
    expect(screen.getByText('inspect →')).toBeInTheDocument()
  })

  // New CRD parity tests
  it('hides the Ready phase pill beside Online', () => {
    const { container } = render(<KnightCard knight={mockKnight} />)
    expect(container.querySelector('.bg-green-500\\/20')).not.toBeInTheDocument()
  })

  it('shows a phase pill in words when it adds information', () => {
    render(<KnightCard knight={{ ...mockKnight, phase: 'PartiallySucceeded' }} />)
    const pill = screen.getByText('Partially succeeded')
    expect(pill).toHaveAttribute('title', 'PartiallySucceeded')
  })

  it('renders Degraded phase with yellow styling', () => {
    const degradedKnight = { ...mockKnight, phase: 'Degraded' }
    const { container } = render(<KnightCard knight={degradedKnight} />)
    expect(screen.getByText('Degraded')).toBeInTheDocument()
    const badge = container.querySelector('.bg-yellow-500\\/20')
    expect(badge).toBeInTheDocument()
  })

  it('shows one red Suspended label when the knight is suspended', () => {
    render(<KnightCard knight={{ ...mockKnight, suspend: true, phase: 'Suspended' }} />)
    expect(screen.getAllByText('Suspended')).toHaveLength(1)
    expect(screen.queryByText('SUSPENDED')).not.toBeInTheDocument()
    expect(screen.getByTestId('knight-status-dot')).toHaveClass('bg-red-500')
  })

  it('does not show Suspended when the knight is not suspended', () => {
    render(<KnightCard knight={mockKnight} />)
    expect(screen.queryByText('Suspended')).not.toBeInTheDocument()
  })

  it('says "Scaled to zero" once, with a steady dot, no Suspended pill and an Asleep tile', () => {
    render(<KnightCard knight={{ ...mockKnight, status: 'scaled-to-zero', ready: false, phase: 'Suspended' }} />)
    expect(screen.getAllByText('Scaled to zero')).toHaveLength(1)
    expect(screen.queryByText('Suspended')).not.toBeInTheDocument()
    expect(screen.queryByText('Not Ready')).not.toBeInTheDocument()
    expect(screen.getByText('Asleep')).toBeInTheDocument()
    expect(screen.getByTestId('knight-status-dot')).not.toHaveClass('animate-pulse')
  })

  it('pulses the dot only while busy or starting', () => {
    const { rerender } = render(<KnightCard knight={mockKnight} />)
    expect(screen.getByTestId('knight-status-dot')).not.toHaveClass('animate-pulse')
    rerender(<KnightCard knight={{ ...mockKnight, status: 'busy' }} />)
    expect(screen.getByTestId('knight-status-dot')).toHaveClass('animate-pulse')
  })

  it('keeps the runtime badge in the status area, not absolutely positioned', () => {
    render(<KnightCard knight={mockKnight} />)
    const badge = screen.getByText('deployment')
    expect(screen.getByTestId('knight-status-area')).toContainElement(badge)
    expect(badge.className).not.toContain('absolute')
  })

  it('renders runtime badge for deployment', () => {
    render(<KnightCard knight={mockKnight} />)
    expect(screen.getByText('deployment')).toBeInTheDocument()
  })

  it('renders runtime badge for sandbox with purple styling', () => {
    const sandboxKnight = { ...mockKnight, runtime: 'sandbox' }
    const { container } = render(<KnightCard knight={sandboxKnight} />)
    expect(screen.getByText('sandbox')).toBeInTheDocument()
    const badge = container.querySelector('.bg-purple-500\\/20')
    expect(badge).toBeInTheDocument()
  })

  it('renders model short name', () => {
    render(<KnightCard knight={mockKnight} />)
    // Model short name extraction: "claude-sonnet-4-20250514" -> "sonnet-4"
    expect(screen.getByText(/sonnet-4/)).toBeInTheDocument()
  })

  it('displays performance metrics when tasks completed/failed are provided', () => {
    render(<KnightCard knight={mockKnight} />)
    expect(screen.getByText('100')).toBeInTheDocument() // tasksCompleted
  })

  it('calculates and displays success rate', () => {
    const knight = { ...mockKnight, tasksCompleted: 95, tasksFailed: 5 }
    render(<KnightCard knight={knight} />)
    // Success rate: 95/(95+5) = 95%
    expect(screen.getByText(/95%/)).toBeInTheDocument()
  })

  it('displays total cost when provided', () => {
    // totalCost is rendered verbatim from the CRD string
    render(<KnightCard knight={mockKnight} />)
    expect(screen.getByText('12.45')).toBeInTheDocument()
  })

  it('handles knight without optional CRD fields', () => {
    const minimalKnight: Knight = {
      name: 'minimal',
      domain: 'general',
      status: 'online',
      ready: true,
      restarts: 0,
      age: '1h',
      image: 'knight:latest',
     
      labels: {},
    }
    
    render(<KnightCard knight={minimalKnight} />)
    // Unknown knights fall back to a config title equal to the name,
    // so 'minimal' renders twice (name + title)
    expect(screen.getAllByText('minimal').length).toBeGreaterThan(0)
    expect(screen.queryByText('Suspended')).not.toBeInTheDocument()
  })

  describe('agent card (#243)', () => {
    it('shows the card description, live badge and load for a card with skills', () => {
      render(<KnightCard knight={mockKnight} card={galahadCard} />)
      expect(screen.getByText('Security analyst: CVE triage and the daily security brief.')).toBeInTheDocument()
      const badge = screen.getByTestId('card-state')
      expect(badge).toHaveTextContent('live')
      expect(badge).toHaveTextContent('1/3')
    })

    it('shows a not-live badge when no pod answers', () => {
      render(<KnightCard knight={{ ...mockKnight, status: 'scaled-to-zero' }} card={{ ...galahadCard, live: false, stats: null }} />)
      expect(screen.getByTestId('card-state')).toHaveTextContent('not live')
    })

    it('marks a knight suspended from its card', () => {
      render(<KnightCard knight={{ ...mockKnight, name: 'patsy' }} card={patsyCard} />)
      expect(screen.getByText('Suspended')).toBeInTheDocument()
      expect(screen.getByText('Vault keeper: files notes and briefings.')).toBeInTheDocument()
      expect(screen.queryByTestId('card-state')).not.toBeInTheDocument()
    })

    it('renders the card-less view for a knight without a card', () => {
      render(<KnightCard knight={mockKnight} />)
      expect(screen.queryByTestId('card-state')).not.toBeInTheDocument()
      expect(screen.getByText('galahad')).toBeInTheDocument()
    })
  })
})

describe('KnightCard isolation badge (#269)', () => {
  it('shows an isolated knight as isolated', () => {
    render(<KnightCard knight={{ ...mockKnight, isolation: isolated }} />)
    expect(screen.getByTestId('isolation-badge')).toHaveTextContent('isolated')
  })

  it('shows an opted-out knight with its reason on hover', () => {
    render(<KnightCard knight={{ ...mockKnight, isolation: optedOut }} />)
    const badge = screen.getByTestId('isolation-badge')
    expect(badge).toHaveTextContent('opted out')
    expect(badge).toHaveAttribute('title', 'Opted out (egress: unrestricted): scrapes arbitrary sites')
  })

  it('shows not enforced with the condition reason on hover', () => {
    render(<KnightCard knight={{ ...mockKnight, isolation: notEnforced }} />)
    const badge = screen.getByTestId('isolation-badge')
    expect(badge).toHaveTextContent('not enforced')
    expect(badge.getAttribute('title')).toMatch(/^FQDNPolicyUnavailable/)
  })

  it('shows no badge when the API reports no isolation', () => {
    render(<KnightCard knight={mockKnight} />)
    expect(screen.queryByTestId('isolation-badge')).not.toBeInTheDocument()
  })
})

describe('KnightCard age', () => {
  it('shows a readable age and "uptime" for a ready pod', () => {
    const createdAt = new Date(Date.now() - (44 * 86400 + 3 * 3600 + 60) * 1000).toISOString()
    render(<KnightCard knight={{ ...mockKnight, age: '1059h1m0s', createdAt }} />)
    expect(screen.getByText('44d 3h uptime')).toBeInTheDocument()
  })
  it('labels it "age" when the knight is not ready', () => {
    const createdAt = new Date(Date.now() - 3 * 3600 * 1000 - 60000).toISOString()
    render(<KnightCard knight={{ ...mockKnight, ready: false, status: 'offline', createdAt }} />)
    expect(screen.getByText('3h 1m age')).toBeInTheDocument()
  })
  it('uses the container start time for uptime when startedAt is set', () => {
    const createdAt = new Date(Date.now() - 44 * 86400 * 1000).toISOString()
    const startedAt = new Date(Date.now() - 3 * 3600 * 1000 - 60000).toISOString()
    render(<KnightCard knight={{ ...mockKnight, createdAt, startedAt }} />)
    expect(screen.getByText('3h 1m uptime')).toBeInTheDocument()
  })
  it('falls back to the age string without createdAt', () => {
    render(<KnightCard knight={mockKnight} />)
    expect(screen.getByText('2h 15m uptime')).toBeInTheDocument()
  })
})

describe('KnightCard queue (#579)', () => {
  it('shows queued and running counts', () => {
    render(<KnightCard knight={mockKnight} queue={{ pending: 2, inFlight: 1 }} />)
    expect(screen.getByTestId('knight-queue').textContent).toBe('2 queued · 1 running')
  })

  it('shows the zero line when the knight is idle', () => {
    render(<KnightCard knight={mockKnight} queue={{ pending: 0, inFlight: 0 }} />)
    const line = screen.getByTestId('knight-queue')
    expect(line.textContent).toBe('0 queued · 0 running')
    expect(line.className).toContain('text-gray-400')
  })

  it('hides the line without queue counts', () => {
    render(<KnightCard knight={mockKnight} />)
    expect(screen.queryByTestId('knight-queue')).toBeNull()
  })
})

describe('KnightCard success trend (#765)', () => {
  it('draws the success rate per day, breaking the line at days without data', () => {
    const { container } = render(<KnightCard knight={mockKnight} successTrend={[null, 0.5, 1, null, 1, null, null]} />)
    const trend = screen.getByTestId('knight-success-trend')
    expect(trend).toHaveTextContent('100%')
    expect(screen.getByRole('img', { name: /latest 100%/ })).toBeInTheDocument()
    expect(container.querySelectorAll('[data-testid="knight-success-trend"] path')).toHaveLength(1)
    expect(container.querySelectorAll('[data-testid="knight-success-trend"] circle')).toHaveLength(1)
  })
  it('says there are no finished tasks when every day is empty', () => {
    render(<KnightCard knight={mockKnight} successTrend={[null, null, null, null, null, null, null]} />)
    expect(screen.getByRole('img', { name: /no finished tasks/ })).toBeInTheDocument()
  })
  it('has no sparkline without usage', () => {
    render(<KnightCard knight={mockKnight} />)
    expect(screen.queryByTestId('knight-success-trend')).toBeNull()
  })
})
