import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { RoundTablesPage } from './RoundTables'
import type { RoundTable } from '../lib/types'

const base = { namespace: 'ns', phase: 'Ready', knightsReady: 3, knightsTotal: 5, natsPrefix: 'p', costBudgetUSD: '', totalCost: '0' }
const tables: RoundTable[] = [
  { ...base, name: 'roundtable-dev', plannerKnight: 'dev-planner', plannerEnabled: true, knightsScaledToZero: 2, knightsSuspended: 0, knightsNotReady: 0, policies: { costBudgetUSD: '', maxConcurrentPlanTasks: 6, maxMissions: 3 } },
  { ...base, name: 'personal', plannerEnabled: false, knightsSuspended: 1, policies: { costBudgetUSD: '', maxConcurrentPlanTasks: 0, maxMissions: 0 } },
]

let fetchState: { data?: RoundTable[]; error: string | null; updatedAt?: number | null; loading?: boolean } = { data: tables, error: null }
const polled: string[] = []
vi.mock('../hooks/usePolledFetch', () => ({
  // data omitted in a test means "the page's own default", so the [] passed by the page is used
  usePolledFetch: (url: string, _ms: number, initial: RoundTable[]) => (
    polled.push(url), { ...fetchState, data: fetchState.data ?? initial, loading: fetchState.loading ?? false, refresh: vi.fn() }
  ),
}))

afterEach(() => { fetchState = { data: tables, error: null }; polled.length = 0 })

const renderPage = (url = '/missions?tab=tables') =>
  render(<MemoryRouter initialEntries={[url]}><RoundTablesPage /></MemoryRouter>)

describe('RoundTablesPage planner and breakdown', () => {
  it('requests the round tables endpoint', () => {
    renderPage()
    expect(polled.length).toBeGreaterThan(0)
    for (const u of polled) expect(u).toBe('/api/roundtables')
  })
  it('links to the Architecture page', () => {
    renderPage()
    expect(screen.getByRole('link', { name: /Architecture/ }).getAttribute('href')).toBe('/architecture')
  })
  it('shows the last refresh time next to Refresh', () => {
    fetchState = { data: tables, error: null, updatedAt: new Date(2026, 0, 2, 14, 3, 21).getTime() }
    renderPage()
    const expected = new Date(2026, 0, 2, 14, 3, 21).toLocaleTimeString()
    expect(screen.getByText(/^Updated /).textContent).toContain(expected)
  })
  it('shows no time before the first successful fetch', () => {
    renderPage()
    expect(screen.queryByText(/^Updated /)).toBeNull()
  })
  it('shows planner link and asleep count', () => {
    renderPage()
    expect(screen.getByText('2 round tables')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'dev-planner' })).toBeTruthy()
    expect(screen.getByTestId('breakdown-roundtable-dev').textContent).toBe('3 ready, 2 asleep, 0 suspended, 0 not ready')
  })
  it('links the planner to its drawer on the fleet page', () => {
    renderPage()
    expect(screen.getByRole('link', { name: 'dev-planner' }).getAttribute('href')).toBe('/fleet?table=roundtable-dev&knight=dev-planner')
  })
  it('shows "Planner: none" when disabled and defaults missing counts', () => {
    renderPage()
    expect(screen.getByText('Planner: none')).toBeTruthy()
    expect(screen.getByTestId('breakdown-personal').textContent).toBe('3 ready, 0 asleep, 1 suspended, 0 not ready')
  })
  it('respects the table selector', () => {
    renderPage('/missions?tab=tables&table=personal')
    expect(screen.queryByText('roundtable-dev')).toBeNull()
    expect(screen.getByText('personal')).toBeTruthy()
  })
  it('shows Max Concurrent Plan Tasks, unlimited for 0, and no removed policies', () => {
    renderPage()
    screen.getAllByText('More details').forEach(b => fireEvent.click(b))
    const rows = screen.getAllByText('Max Concurrent Plan Tasks').map(e => e.parentElement?.textContent)
    expect(rows).toContain('Max Concurrent Plan Tasks6')
    expect(rows).toContain('Max Concurrent Plan Tasksunlimited')
    expect(screen.queryByText('Max Knights')).toBeNull()
    expect(screen.queryByText('Max Concurrent Tasks')).toBeNull()
  })
})

describe('RoundTablesPage load failure', () => {
  it('shows the error and no empty state', () => {
    fetchState = { data: [], error: 'boom' }
    renderPage()
    expect(screen.getByText(/Failed to load round tables: boom/)).toBeTruthy()
    expect(screen.queryByText('No round tables found.')).toBeNull()
  })
})

describe('RoundTablesPage budgets and toggle', () => {
  const capped: RoundTable = { ...base, name: 'capped', costBudgetUSD: '50', totalCost: '12.4', policies: { costBudgetUSD: '50', maxConcurrentPlanTasks: 0, maxMissions: 0 } }
  const unlimited: RoundTable = { ...base, name: 'open', costBudgetUSD: '0', totalCost: '12.4', policies: { costBudgetUSD: '', maxConcurrentPlanTasks: 0, maxMissions: 0 } }

  it('shows the budget on the card only when there is one', () => {
    fetchState = { data: [capped, unlimited], error: null }
    renderPage()
    expect(screen.getByText(/\/ \$50\.00/)).toBeTruthy()
    expect(screen.getAllByText(/\$12\.40/).length).toBe(2)
    expect(screen.queryByText(/\/ \$0/)).toBeNull()
  })

  it('reads unlimited budgets and max missions in the policies block', () => {
    fetchState = { data: [unlimited], error: null }
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /more details/i }))
    const budgetRow = screen.getByText('Cost Budget').parentElement
    expect(budgetRow?.textContent).toBe('Cost Budgetunlimited')
    expect(screen.getByText('Max Missions').parentElement?.textContent).toBe('Max Missionsunlimited')
  })

  it('never shows a bare dollar sign for an empty budget', () => {
    fetchState = { data: [unlimited], error: null }
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /more details/i }))
    expect(screen.queryByText('$')).toBeNull()
  })

  it('exposes aria-expanded and aria-controls on the toggle', () => {
    fetchState = { data: [capped], error: null }
    renderPage()
    const btn = screen.getByRole('button', { name: /more details/i })
    expect(btn).toHaveAttribute('aria-expanded', 'false')
    const id = btn.getAttribute('aria-controls')
    expect(id).toBeTruthy()
    fireEvent.click(btn)
    expect(screen.getByRole('button', { name: /less/i })).toHaveAttribute('aria-expanded', 'true')
    expect(document.getElementById(id!)).toBeTruthy()
  })

  it('keeps the details element mounted (hidden) so aria-controls resolves', () => {
    fetchState = { data: [capped], error: null }
    renderPage()
    const btn = screen.getByRole('button', { name: /more details/i })
    const el = document.getElementById(btn.getAttribute('aria-controls')!)
    expect(el).toBeTruthy()
    expect(el).toHaveAttribute('hidden')
    fireEvent.click(btn)
    expect(el).not.toHaveAttribute('hidden')
    fetchState = { data: tables, error: null }
  })

  it('renders a zero total cost as $0.00', () => {
    fetchState = { data: [{ ...capped, totalCost: '0' }], error: null }
    renderPage()
    expect(screen.getByText('$0.00')).toBeInTheDocument()
    expect(screen.queryByText('$0.0000')).toBeNull()
    fetchState = { data: tables, error: null }
  })
})

describe('RoundTablesPage subtitle and default data', () => {
  const count = (n: number) => `${n} round tables`
  it('uses an empty list when the fetch has no data yet', () => {
    fetchState = { data: undefined, error: null }
    renderPage()
    expect(screen.getByText('No round tables found.')).toBeTruthy()
    expect(screen.getByText('0 round tables')).toBeTruthy()
    fetchState = { data: tables, error: null }
  })
  it('shows the count while loads succeed with no tables', () => {
    fetchState = { data: [], error: null }
    renderPage()
    expect(screen.getByText('0 round tables')).toBeTruthy()
    fetchState = { data: tables, error: null }
  })
  it('hides the count while loading, even with tables', () => {
    fetchState = { data: tables, error: null, loading: true }
    renderPage()
    expect(screen.queryByText(count(2))).toBeNull()
    fetchState = { data: tables, error: null }
  })
  it('hides the count when the load failed with nothing to show', () => {
    fetchState = { data: [], error: 'boom' }
    renderPage()
    expect(screen.queryByText(/^\d+ round tables?$/)).toBeNull()
    fetchState = { data: tables, error: null }
  })
  it('keeps the count when the load failed but tables are still shown', () => {
    fetchState = { data: tables, error: 'boom' }
    renderPage()
    expect(screen.getByText(count(2))).toBeTruthy()
    fetchState = { data: tables, error: null }
  })
})

describe('RoundTablesPage expand toggle', () => {
  it('collapses again on a second click', () => {
    fetchState = { data: [tables[0]], error: null }
    renderPage()
    const btn = screen.getByRole('button', { name: /more details/i })
    fireEvent.click(btn)
    expect(screen.getByRole('button', { name: /less/i })).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(screen.getByRole('button', { name: /less/i }))
    expect(screen.getByRole('button', { name: /more details/i })).toHaveAttribute('aria-expanded', 'false')
    fetchState = { data: tables, error: null }
  })
  it('rotates the chevron only while expanded', () => {
    fetchState = { data: [tables[0]], error: null }
    renderPage()
    const btn = screen.getByRole('button', { name: /more details/i })
    const chevronClasses = () => (btn.querySelector('svg')!.getAttribute('class') ?? '').split(/\s+/).filter(c => c && !c.startsWith('lucide'))
    expect(chevronClasses()).toEqual(['w-3', 'h-3', 'transition-transform'])
    fireEvent.click(btn)
    expect(chevronClasses()).toEqual(['w-3', 'h-3', 'transition-transform', 'rotate-180'])
    fetchState = { data: tables, error: null }
  })
})

describe('RoundTablesPage details visibility', () => {
  const bare: RoundTable = { ...base, name: 'bare' }
  it('offers no details toggle when there is nothing to show', () => {
    fetchState = { data: [bare], error: null }
    renderPage()
    expect(screen.queryByRole('button', { name: /more details/i })).toBeNull()
    expect(screen.queryByText('Active Missions')).toBeNull()
    fetchState = { data: tables, error: null }
  })
  it('offers the toggle for a table with only active missions set to zero', () => {
    fetchState = { data: [{ ...bare, activeMissions: 0 }], error: null }
    renderPage()
    expect(screen.getByRole('button', { name: /more details/i })).toBeTruthy()
    fetchState = { data: tables, error: null }
  })
  it('offers the toggle for a table with only total tasks set to zero', () => {
    fetchState = { data: [{ ...bare, totalTasksCompleted: 0 }], error: null }
    renderPage()
    expect(screen.getByRole('button', { name: /more details/i })).toBeTruthy()
    fetchState = { data: tables, error: null }
  })
  it('offers the toggle for a suspended table', () => {
    fetchState = { data: [{ ...bare, suspend: true }], error: null }
    renderPage()
    expect(screen.getByRole('button', { name: /more details/i })).toBeTruthy()
    fetchState = { data: tables, error: null }
  })
  it('shows the Suspended badge only for suspended tables', () => {
    fetchState = { data: [bare, { ...bare, name: 'paused', suspend: true }], error: null }
    renderPage()
    expect(screen.getAllByText('Suspended')).toHaveLength(1)
    fetchState = { data: tables, error: null }
  })
  it('shows the phase, or Unknown when the phase is empty', () => {
    fetchState = { data: [{ ...bare, phase: '' }], error: null }
    renderPage()
    expect(screen.getByText('Unknown')).toBeTruthy()
    fetchState = { data: tables, error: null }
  })
  it('shows the phase text rather than Unknown when set', () => {
    fetchState = { data: [{ ...bare, phase: 'Ready' }], error: null }
    renderPage()
    expect(screen.queryByText('Unknown')).toBeNull()
    fetchState = { data: tables, error: null }
  })
  it('shows the planner link only when the planner is enabled and named', () => {
    fetchState = { data: [{ ...bare, plannerEnabled: false, plannerKnight: 'hidden-planner' }], error: null }
    renderPage()
    expect(screen.queryByRole('link', { name: 'hidden-planner' })).toBeNull()
    expect(screen.getByText('Planner: none')).toBeTruthy()
    fetchState = { data: [{ ...bare, plannerKnight: '' }], error: null }
    renderPage()
    expect(screen.getAllByText('Planner: none').length).toBeGreaterThan(0)
    fetchState = { data: tables, error: null }
  })
  it('fills the readiness bar by ready over total', () => {
    fetchState = { data: [{ ...bare, knightsReady: 3, knightsTotal: 5 }], error: null }
    const { container } = render(<MemoryRouter><RoundTablesPage /></MemoryRouter>)
    const fill = container.querySelector('div[style*="width"]') as HTMLElement
    expect(fill.style.width).toBe('60%')
    fetchState = { data: tables, error: null }
  })
  it('shows an empty readiness bar when there are no knights', () => {
    fetchState = { data: [{ ...bare, knightsReady: 0, knightsTotal: 0 }], error: null }
    const { container } = render(<MemoryRouter><RoundTablesPage /></MemoryRouter>)
    const fill = container.querySelector('div[style*="width"]') as HTMLElement
    expect(fill.style.width).toBe('0%')
    fetchState = { data: tables, error: null }
  })
  it('shows the NATS prefix only when one is set', () => {
    fetchState = { data: [{ ...bare, natsPrefix: '' }], error: null }
    renderPage()
    expect(screen.queryByText('NATS Prefix')).toBeNull()
    fetchState = { data: tables, error: null }
  })
  it('shows the NATS prefix when set', () => {
    fetchState = { data: [{ ...bare, natsPrefix: 'rt-x' }], error: null }
    renderPage()
    expect(screen.getByText('NATS Prefix')).toBeTruthy()
    expect(screen.getByText('rt-x')).toBeTruthy()
    fetchState = { data: tables, error: null }
  })
  it('does not show an unlimited budget as a cap', () => {
    fetchState = { data: [{ ...bare, costBudgetUSD: '', totalCost: '1' }], error: null }
    renderPage()
    expect(screen.queryByText(/\/ unlimited/)).toBeNull()
    fetchState = { data: tables, error: null }
  })
  it('shows the description only when set', () => {
    fetchState = { data: [{ ...bare, policies: { costBudgetUSD: '', maxConcurrentPlanTasks: 0, maxMissions: 0 } }], error: null }
    const { container } = render(<MemoryRouter><RoundTablesPage /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: /more details/i }))
    const details = container.querySelector('[id^="rt-bare-details"]') as HTMLElement
    expect(details.querySelector('p')).toBeNull()
    fetchState = { data: tables, error: null }
  })
  it('shows the description text when set', () => {
    fetchState = { data: [{ ...bare, description: 'Runs the dev team' }], error: null }
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /more details/i }))
    expect(screen.getByText('Runs the dev team')).toBeTruthy()
    fetchState = { data: tables, error: null }
  })
  it('shows only the policies block when there are no missions figures', () => {
    fetchState = { data: [{ ...bare, policies: { costBudgetUSD: '', maxConcurrentPlanTasks: 0, maxMissions: 0 } }], error: null }
    const { container } = render(<MemoryRouter><RoundTablesPage /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: /more details/i }))
    const details = container.querySelector('[id^="rt-bare-details"]') as HTMLElement
    expect(within(details).getByText('Cost Budget')).toBeTruthy()
    expect(details.children).toHaveLength(1)
    fetchState = { data: tables, error: null }
  })
  it('shows the missions block with active missions only', () => {
    fetchState = { data: [{ ...bare, activeMissions: 2 }], error: null }
    const { container } = render(<MemoryRouter><RoundTablesPage /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: /more details/i }))
    const details = container.querySelector('[id^="rt-bare-details"]') as HTMLElement
    expect(within(details).getByText('Active Missions')).toBeTruthy()
    expect(within(details).queryByText('Total Tasks Completed')).toBeNull()
    fetchState = { data: tables, error: null }
  })
  it('shows only total tasks in the missions block when that is the only figure', () => {
    fetchState = { data: [{ ...bare, totalTasksCompleted: 7 }], error: null }
    const { container } = render(<MemoryRouter><RoundTablesPage /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: /more details/i }))
    const details = container.querySelector('[id^="rt-bare-details"]') as HTMLElement
    expect(within(details).queryByText('Active Missions')).toBeNull()
    expect(within(details).getByText('Total Tasks Completed')).toBeTruthy()
    expect(within(details).getByText('7')).toBeTruthy()
    fetchState = { data: tables, error: null }
  })
  it('shows zero active missions in the card and details, not yellow', () => {
    fetchState = { data: [{ ...bare, activeMissions: 0 }], error: null }
    const { container } = render(<MemoryRouter><RoundTablesPage /></MemoryRouter>)
    const cardCell = screen.getAllByText('Active Missions')[0].parentElement!.lastElementChild as HTMLElement
    expect(cardCell.textContent).toBe('0')
    expect(cardCell.className).toContain('text-gray-400')
    expect(cardCell.className).not.toContain('text-yellow-400')
    fireEvent.click(screen.getByRole('button', { name: /more details/i }))
    const details = container.querySelector('[id^="rt-bare-details"]') as HTMLElement
    const detailCell = within(details).getByText('Active Missions').parentElement!.lastElementChild as HTMLElement
    expect(detailCell.className).toContain('text-gray-300')
    expect(detailCell.className).not.toContain('text-yellow-400')
    fetchState = { data: tables, error: null }
  })
  it('highlights active missions in yellow when there are some', () => {
    fetchState = { data: [{ ...bare, activeMissions: 2 }], error: null }
    const { container } = render(<MemoryRouter><RoundTablesPage /></MemoryRouter>)
    const cardCell = screen.getAllByText('Active Missions')[0].parentElement!.lastElementChild as HTMLElement
    expect(cardCell.className).toContain('text-yellow-400')
    expect(cardCell.className).toContain('font-medium')
    fireEvent.click(screen.getByRole('button', { name: /more details/i }))
    const details = container.querySelector('[id^="rt-bare-details"]') as HTMLElement
    const detailCell = within(details).getByText('Active Missions').parentElement!.lastElementChild as HTMLElement
    expect(detailCell.className).toContain('text-yellow-400')
    fetchState = { data: tables, error: null }
  })
  it('hides the active missions row on the card when the count is unknown', () => {
    fetchState = { data: [{ ...bare, totalTasksCompleted: 3 }], error: null }
    renderPage()
    expect(screen.queryByText('Active Missions')).toBeNull()
    fetchState = { data: tables, error: null }
  })
})
