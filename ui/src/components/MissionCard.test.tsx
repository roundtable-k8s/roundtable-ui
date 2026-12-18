import { describe, it, expect, vi } from 'vitest'
import { apiGet, apiDelete, ApiError } from '../lib/api'
import { render, screen, within, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import userEvent from '@testing-library/user-event'
import { MissionCard } from './MissionCard'
import type { Mission } from '../hooks/useMissions'

vi.mock('../lib/api', () => ({
  apiGet: vi.fn(() => Promise.reject(new Error('none'))),
  apiDelete: vi.fn(() => Promise.resolve()),
  ApiError: class ApiError extends Error {
    status: number
    constructor(status: number, message: string) { super(message); this.status = status }
  },
}))

function mission(over: Partial<Mission> = {}): Mission {
  return {
    name: 'costly', namespace: 'roundtable', phase: 'Succeeded', objective: 'spend wisely',
    startedAt: null, expiresAt: null, knights: ['lancelot', 'galahad'], chains: ['build', 'gone'],
    costBudgetUSD: '', totalCost: '0.7500', ttlSeconds: 3600, timeoutSeconds: 1800, roundTableRef: 'rt',
    ...over,
  }
}

describe('MissionCard cost', () => {
  it('shows the mission total and tokens, per-chain cost and the notional part', async () => {
    render(<MissionCard mission={mission({
      tokens: { input: 30000, output: 4500 },
      notionalCostUSD: '0.250000',
      chainStatuses: [
        { name: 'build', chainCRName: 'costly-build', phase: 'Succeeded', costUSD: '0.750000', tokens: { input: 30000, output: 4500 }, notionalCostUSD: '0.250000' },
        { name: 'gone', chainCRName: 'costly-gone', phase: 'Pending' },
      ],
    })} />)

    const total = screen.getByLabelText('mission cost')
    expect(total).toHaveTextContent('$0.75')
    expect(total).toHaveTextContent('incl. $0.25 notional')
    expect(total).toHaveTextContent('30k in / 4.5k out')

    await userEvent.click(screen.getByRole('button', { name: /Chains \(2\)/ }))
    const build = screen.getByLabelText('build cost')
    expect(build).toHaveTextContent('$0.75')
    expect(build).toHaveTextContent('incl. $0.25 notional')
    expect(build).toHaveTextContent('30k in / 4.5k out')
    const gone = screen.getByLabelText('gone cost')
    expect(gone).toHaveTextContent('—')
    expect(within(gone).queryByText(/notional/)).toBeNull()
  })

  it('marks an all-subscription mission notional', () => {
    render(<MissionCard mission={mission({ notionalCostUSD: '0.750000' })} />)
    const total = screen.getByLabelText('mission cost')
    expect(within(total).getByText('notional')).toBeInTheDocument()
    expect(within(total).getByText('$0.75').parentElement).toHaveAttribute('title', expect.stringMatching(/subscription/))
  })

  it('renders without cost data', () => {
    render(<MissionCard mission={mission({ totalCost: '' })} />)
    const total = screen.getByLabelText('mission cost')
    expect(total).toHaveTextContent('Costno cost yet')
    expect(total).toHaveTextContent('Tokens—')
  })
})

describe('MissionCard trace link', () => {
  const id = '0af7651916cd43dd8448eb211c80319c'
  it('links to the trace when configured', async () => {
    vi.mocked(apiGet).mockImplementation((url: string) =>
      url === '/api/config' ? Promise.resolve({ traceUrlTemplate: 'https://t.example/trace/{traceId}' }) : Promise.reject(new Error('none')))
    render(<MissionCard mission={mission({ traceId: id })} />)
    expect(await screen.findByRole('link', { name: /View trace/ })).toHaveAttribute('href', `https://t.example/trace/${id}`)
  })
  it('shows no link without a trace id', async () => {
    vi.mocked(apiGet).mockImplementation((url: string) =>
      url === '/api/config' ? Promise.resolve({ traceUrlTemplate: 'https://t.example/trace/{traceId}' }) : Promise.reject(new Error('none')))
    render(<MissionCard mission={mission()} />)
    await Promise.resolve()
    expect(screen.queryByRole('link', { name: /View trace/ })).toBeNull()
  })
})

describe('MissionCard details link and timing', () => {
  it('renders view details and a pointer cursor only with onClick', () => {
    const { container, rerender } = render(<MissionCard mission={mission()} />)
    expect(screen.queryByText(/view details/)).toBeNull()
    expect(container.firstElementChild!.className).not.toContain('cursor-pointer')
    rerender(<MissionCard mission={mission()} onClick={() => {}} />)
    expect(screen.getByText(/view details/)).toBeInTheDocument()
    expect(container.firstElementChild!.className).toContain('cursor-pointer')
  })

  it('does not show a duration ending at expiresAt when completedAt is missing', () => {
    render(<MissionCard mission={mission({ startedAt: '2026-01-01T00:00:00Z', expiresAt: '2026-01-01T05:00:00Z' })} />)
    expect(screen.getByText('Finished (time unknown)')).toBeInTheDocument()
    expect(screen.queryByText(/Duration/)).toBeNull()
  })

  it('treats CleaningUp as finished only with completedAt', () => {
    const { unmount } = render(<MissionCard mission={mission({ phase: 'CleaningUp', startedAt: '2026-01-01T00:00:00Z' })} />)
    expect(screen.queryByRole('button', { name: /results/ })).toBeNull()
    unmount()
    render(<MissionCard mission={mission({ phase: 'CleaningUp', completedAt: '2026-01-01T00:01:00Z' })} />)
    expect(screen.getByRole('button', { name: /results/ })).toBeInTheDocument()
  })

  it('sets aria-expanded on toggles', async () => {
    render(<MissionCard mission={mission({ successCriteria: 'ok' })} />)
    const b = screen.getByRole('button', { name: /Success Criteria/ })
    expect(b).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(b)
    expect(b).toHaveAttribute('aria-expanded', 'true')
  })
})

describe('MissionCard results', () => {
  it('encodes the name; 404 is "No results", others are errors', async () => {
    const get = vi.mocked(apiGet)
    get.mockRejectedValueOnce(new ApiError(404, 'not found'))
    render(<MissionCard mission={mission({ name: 'a/b' })} />)
    await userEvent.click(screen.getByRole('button', { name: 'results' }))
    expect(await screen.findByText('No results stored yet')).toBeInTheDocument()
    expect(get.mock.calls.at(-1)![0]).toBe('/api/missions/a%2Fb/results')
    await userEvent.click(screen.getByRole('button', { name: 'hide results' }))
    get.mockRejectedValueOnce(new ApiError(500, 'kaput'))
    await userEvent.click(screen.getByRole('button', { name: 'results' }))
    expect(await screen.findByText('Could not load results: kaput')).toBeInTheDocument()
  })
})

describe('MissionCard delete', () => {
  it.each(['Succeeded', 'Failed', 'Expired'])('offers Delete for %s and deletes without opening the card', async (phase) => {
    const onClick = vi.fn(); const onDeleted = vi.fn()
    render(<MissionCard mission={mission({ phase })} onClick={onClick} onDeleted={onDeleted} />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete mission costly' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await vi.waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
    expect(apiDelete).toHaveBeenLastCalledWith('/api/missions/costly')
    expect(onClick).not.toHaveBeenCalled()
  })

  it.each(['Active', 'Planning', 'Pending'])('has no Delete button for %s', (phase) => {
    render(<MissionCard mission={mission({ phase })} />)
    expect(screen.queryByRole('button', { name: /Delete mission/ })).not.toBeInTheDocument()
  })
})

describe('MissionCard budget colour', () => {
  const colour = (cost: string, budget: string) => {
    const { unmount } = render(<MissionCard mission={mission({ costBudgetUSD: budget, totalCost: cost })} />)
    const span = screen.getByText(/ \/ /)
    const cls = span.className
    unmount()
    return cls
  }
  it('is green up to 70%, yellow above 70% and red above 90% of the budget', () => {
    expect(colour('7', '10')).toContain('text-green-400')
    expect(colour('7.1', '10')).toContain('text-yellow-400')
    expect(colour('9', '10')).toContain('text-yellow-400')
    expect(colour('9.1', '10')).toContain('text-red-400')
    expect(colour('25', '10')).toContain('text-red-400')
  })
  it('shows the spend against the budget', () => {
    render(<MissionCard mission={mission({ costBudgetUSD: '10', totalCost: '2.5' })} />)
    expect(screen.getByText(/ \/ /)).toHaveTextContent('$2.50 / $10.00')
  })

  it('shows the same "no cost yet" in the total and the budget line without cost data (#851)', () => {
    render(<MissionCard mission={mission({ costBudgetUSD: '10', totalCost: '' })} />)
    expect(screen.getByText(/ \/ /)).toHaveTextContent('no cost yet / $10.00')
    expect(screen.getByLabelText('mission cost')).toHaveTextContent('no cost yet')
    expect(screen.queryByText(/\$0\.0000/)).not.toBeInTheDocument()
  })
})

describe('MissionCard knights (#851)', () => {
  it('names the knights of a planned mission', () => {
    render(<MissionCard mission={mission({ phase: 'Active', metaMission: true, knights: ['planned-scout', 'galahad'] })} />)
    const row = screen.getByLabelText('mission knights')
    expect(within(row).getByRole('img', { name: 'planned-scout' })).toBeInTheDocument()
    expect(within(row).getByRole('img', { name: 'galahad' })).toBeInTheDocument()
  })
})

describe('MissionCard mutant coverage', () => {
  const R = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>)

  it('treats a card with null knights and chains as empty', () => {
    R(<MissionCard mission={mission({ knights: null, chains: null })} />)
    expect(within(screen.getByLabelText('mission knights')).queryAllByRole('img')).toHaveLength(0)
    expect(screen.getByText('Chains').nextElementSibling).toBeNull()
    expect(screen.getAllByText('0').length).toBeGreaterThan(0)
  })

  it.each(['Succeeded', 'Failed', 'Expired'])('shows %s without a completion time as finished', (phase) => {
    R(<MissionCard mission={mission({ phase })} />)
    expect(screen.getByText('Finished (time unknown)')).toBeInTheDocument()
  })

  it('shows the completion time of a finished mission', () => {
    R(<MissionCard mission={mission({ completedAt: '2026-01-01T00:01:00Z' })} />)
    expect(screen.getByText(/^Completed /)).toBeInTheDocument()
  })

  it('does not treat running phases as finished', () => {
    R(<MissionCard mission={mission({ phase: 'Active' })} />)
    expect(screen.getByText('Not started')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /results/ })).toBeNull()
  })

  it('shows a started time for a running mission', () => {
    R(<MissionCard mission={mission({ phase: 'Active', startedAt: '2026-01-01T00:00:00Z' })} />)
    expect(screen.getByText(/^Started /)).toBeInTheDocument()
  })

  it('shows the planner status only while planning and hides the plan result then', () => {
    const planningResult = { completedAt: '', chainsGenerated: 1, knightsGenerated: 2, skillsGenerated: 3 }
    const { unmount } = R(<MissionCard mission={mission({ phase: 'Planning', planningResult })} />)
    expect(screen.getByText('Planner generating execution plan...')).toBeInTheDocument()
    expect(screen.queryByText('Planning Complete')).toBeNull()
    unmount()
    R(<MissionCard mission={mission({ phase: 'Active', planningResult })} />)
    expect(screen.queryByText('Planner generating execution plan...')).toBeNull()
    expect(screen.getByText('Planning Complete')).toBeInTheDocument()
  })

  it('shows no plan result when there is none', () => {
    R(<MissionCard mission={mission({ phase: 'Active' })} />)
    expect(screen.queryByText('Planning Complete')).toBeNull()
  })

  it('shows the table badge and Meta tag only when asked', () => {
    const { unmount } = R(<MissionCard mission={mission({ table: 'alpha' })} />)
    expect(screen.queryByTestId('table-badge')).toBeNull()
    expect(screen.queryByText('Meta')).toBeNull()
    unmount()
    R(<MissionCard showTable mission={mission({ table: 'alpha', metaMission: true })} />)
    expect(screen.getByTestId('table-badge')).toHaveTextContent('alpha')
    expect(screen.getByText('Meta')).toBeInTheDocument()
  })

  it('links the name without opening the card', async () => {
    const onClick = vi.fn()
    R(<MissionCard mission={mission()} href="/m/costly" onClick={onClick} />)
    await userEvent.click(screen.getByRole('link', { name: 'costly' }))
    expect(onClick).not.toHaveBeenCalled()
  })

  it('lists three knights and counts the rest', () => {
    const { unmount } = R(<MissionCard mission={mission({ knights: ['a', 'b', 'c', 'd', 'e'] })} />)
    expect(within(screen.getByLabelText('mission knights')).getAllByRole('img')).toHaveLength(3)
    expect(screen.getByText('+2')).toBeInTheDocument()
    unmount()
    R(<MissionCard mission={mission({ knights: ['a', 'b', 'c', 'd'] })} />)
    expect(screen.getByText('+1')).toBeInTheDocument()
    cleanup()
    R(<MissionCard mission={mission({ knights: ['a', 'b', 'c'] })} />)
    expect(screen.queryByText(/^\+\d/)).toBeNull()
  })

  it.each(['', '0', '-5'])('shows no budget line for budget "%s"', (b) => {
    R(<MissionCard mission={mission({ costBudgetUSD: b, totalCost: '1' })} />)
    expect(screen.queryByText(/ \/ /)).toBeNull()
    expect(screen.queryByText('0')).toBeNull()
  })

  it('toggles knight statuses, stopping the click', async () => {
    const onClick = vi.fn()
    R(<MissionCard onClick={onClick} mission={mission({ knightStatuses: [{ name: 'galahad', ready: true, tasksCompleted: 1, ephemeral: false }] })} />)
    const b = screen.getByRole('button', { name: /Knights \(1\)/ })
    expect(b).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Ready')).toBeNull()
    await userEvent.click(b)
    expect(b).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Ready')).toBeInTheDocument()
    await userEvent.click(b)
    expect(screen.queryByText('Ready')).toBeNull()
    expect(onClick).not.toHaveBeenCalled()
  })

  it('has no status toggles for empty lists', () => {
    R(<MissionCard mission={mission({ knightStatuses: [], chainStatuses: [] })} />)
    expect(screen.queryByRole('button', { name: /Knights \(/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Chains \(/ })).toBeNull()
  })

  it('toggles chain statuses without opening the card', async () => {
    const onClick = vi.fn()
    R(<MissionCard onClick={onClick} mission={mission({ chainStatuses: [{ name: 'build', chainCRName: 'c', phase: 'Succeeded' }] })} />)
    expect(screen.queryByLabelText('build cost')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /Chains \(1\)/ }))
    expect(screen.getByLabelText('build cost')).toBeInTheDocument()
    expect(onClick).not.toHaveBeenCalled()
  })

  it('toggles success criteria and briefing, only when present', async () => {
    const onClick = vi.fn()
    const { unmount } = R(<MissionCard mission={mission()} />)
    expect(screen.queryByRole('button', { name: /Success Criteria/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Briefing/ })).toBeNull()
    unmount()
    R(<MissionCard onClick={onClick} mission={mission({ successCriteria: 'all green', briefing: 'do it well' })} />)
    expect(screen.queryByText('all green')).toBeNull()
    expect(screen.queryByText('do it well')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /Success Criteria/ }))
    expect(screen.getByText('all green')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Success Criteria/ }))
    expect(screen.queryByText('all green')).toBeNull()
    const br = screen.getByRole('button', { name: /Briefing/ })
    await userEvent.click(br)
    expect(br).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('do it well')).toBeInTheDocument()
    await userEvent.click(br)
    expect(screen.queryByText('do it well')).toBeNull()
    expect(onClick).not.toHaveBeenCalled()
  })

  it('shows results only after asking and does not open the card', async () => {
    const onClick = vi.fn()
    R(<MissionCard onClick={onClick} mission={mission()} />)
    expect(screen.queryByText('No results stored yet')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'results' }))
    expect(onClick).not.toHaveBeenCalled()
  })

  it('deletes without an onDeleted callback', async () => {
    R(<MissionCard mission={mission()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete mission costly' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})
