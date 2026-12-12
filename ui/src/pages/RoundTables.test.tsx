import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { RoundTablesPage } from './RoundTables'
import type { RoundTable } from '../lib/types'

const base = { namespace: 'ns', phase: 'Ready', knightsReady: 3, knightsTotal: 5, natsPrefix: 'p', costBudgetUSD: '', totalCost: '0' }
const tables: RoundTable[] = [
  { ...base, name: 'roundtable-dev', plannerKnight: 'dev-planner', plannerEnabled: true, knightsScaledToZero: 2, knightsSuspended: 0, knightsNotReady: 0, policies: { costBudgetUSD: '', maxConcurrentPlanTasks: 6, maxMissions: 3 } },
  { ...base, name: 'personal', plannerEnabled: false, knightsSuspended: 1, policies: { costBudgetUSD: '', maxConcurrentPlanTasks: 0, maxMissions: 0 } },
]

let fetchState: { data: RoundTable[]; error: string | null; updatedAt?: number | null } = { data: tables, error: null }
const polled: string[] = []
vi.mock('../hooks/usePolledFetch', () => ({
  usePolledFetch: (url: string) => (polled.push(url), { ...fetchState, loading: false, refresh: vi.fn() }),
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
