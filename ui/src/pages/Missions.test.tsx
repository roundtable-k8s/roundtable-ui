import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { MissionsPage } from './Missions'
import { statValue } from '../test/stat'
import type { Mission } from '../hooks/useMissions'

let state: { missions: Mission[]; loading: boolean; error: string | null }
const refresh = vi.fn()
vi.mock('../hooks/useMissions', () => ({ useMissions: () => ({ ...state, refresh }) }))
vi.mock('../components/MissionCard', () => ({
  MissionCard: ({ mission, href, onClick, onDeleted }: { mission: Mission; href?: string; onClick?: () => void; onDeleted?: () => void }) => (
    <div data-testid="mission-card" onClick={onClick}><a href={href}>{mission.name}</a><button aria-label="del" onClick={onDeleted} /></div>
  ),
}))
vi.mock('./MissionWizard', () => ({
  MissionWizard: ({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) => (
    <div data-testid="wizard"><button onClick={onClose}>close</button><button onClick={onCreated}>created</button></div>
  ),
}))

function mission(name: string, phase: string, totalCost = '0'): Mission {
  return {
    name, namespace: 'ns', phase, objective: 'o', startedAt: null, expiresAt: null,
    knights: null, chains: null, costBudgetUSD: '10', totalCost, ttlSeconds: 3600, timeoutSeconds: 600, roundTableRef: 'rt',
  }
}

function UrlProbe() {
  return <span data-testid="url-search">{useLocation().search}</span>
}

const renderPage = (url = '/missions') => render(
  <MemoryRouter initialEntries={[url]}>
    <UrlProbe />
    <Routes>
      <Route path="/missions" element={<MissionsPage />} />
      <Route path="/missions/:name" element={<div>detail page</div>} />
    </Routes>
  </MemoryRouter>,
)

beforeEach(() => {
  refresh.mockReset()
  state = { missions: [], loading: false, error: null }
})

vi.mock('./RoundTables', () => ({ RoundTablesPage: () => <h2>Round tables panel</h2> }))

describe('MissionsPage', () => {
  it('shows Missions by default and Round Tables on ?tab=tables', () => {
    renderPage()
    expect(screen.getByRole('tab', { name: 'Missions', selected: true })).toBeInTheDocument()
    expect(screen.queryByText('Round tables panel')).toBeNull()
    cleanup()
    renderPage('/missions?tab=tables&table=x')
    expect(screen.getByRole('tab', { name: 'Round Tables', selected: true })).toBeInTheDocument()
    expect(screen.getByText('Round tables panel')).toBeInTheDocument()
  })

  it('links each card to its detail page and navigates on click', async () => {
    state = { missions: [mission('a b', 'Active')], loading: false, error: null }
    renderPage()
    expect(screen.getByRole('link', { name: 'a b' })).toHaveAttribute('href', '/missions/a%20b')
    await userEvent.click(screen.getByTestId('mission-card'))
    expect(await screen.findByText('detail page')).toBeInTheDocument()
  })

  it('shows a spinner message while loading', () => {
    state = { missions: [], loading: true, error: null }
    renderPage()
    expect(screen.getByText('Loading missions…')).toBeInTheDocument()
    expect(screen.queryByText('No missions found.')).toBeNull()
  })

  it('shows the empty state', () => {
    renderPage()
    expect(screen.getByText('No missions found.')).toBeInTheDocument()
  })

  it('shows the error', () => {
    state = { missions: [], loading: false, error: 'boom' }
    renderPage()
    expect(screen.getByText(/Failed to load missions: boom/)).toBeInTheDocument()
    expect(screen.queryByText('No missions found.')).toBeNull()
  })

  it('lists missions and totals the stats', () => {
    state = {
      loading: false, error: null,
      missions: [mission('a', 'Active', '1.50'), mission('b', 'Succeeded', '2.00'), mission('c', 'Failed')],
    }
    renderPage()
    expect(screen.getAllByTestId('mission-card').map((c) => c.textContent)).toEqual(['a', 'b', 'c'])
    expect(screen.getByText('3 missions')).toBeInTheDocument()
    expect(screen.getByText('Total Missions').closest('div.rounded-xl')).toHaveTextContent('3')
    expect(screen.getByText('$3.50')).toBeInTheDocument()
  })

  it('counts Active, Succeeded and Failed separately and ignores other phases', () => {
    state = {
      loading: false, error: null,
      missions: [
        mission('a1', 'Active'), mission('a2', 'Active'),
        mission('s1', 'Succeeded'), mission('s2', 'Succeeded'), mission('s3', 'Succeeded'),
        mission('f1', 'Failed'),
        mission('p1', 'Pending'), mission('p2', 'Pending'), mission('p3', 'Pending'), mission('p4', 'Pending'),
      ],
    }
    renderPage()
    expect(statValue('Total Missions')).toBe('10')
    expect(statValue('Active')).toBe('2')
    expect(statValue('Succeeded')).toBe('3')
    expect(statValue('Failed')).toBe('1')
  })

  it('filters by phase and clears the filter', async () => {
    state = { loading: false, error: null, missions: [mission('a', 'Active'), mission('b', 'Failed')] }
    renderPage()
    const filters = screen.getByText('Phase:').nextElementSibling as HTMLElement
    await userEvent.click(within(filters).getByText('Failed'))
    expect(screen.getAllByTestId('mission-card').map((c) => c.textContent)).toEqual(['b'])
    expect(screen.getByText('1 of 2 missions')).toBeInTheDocument()

    await userEvent.click(within(filters).getByText('Expired'))
    expect(screen.getByText('No missions match your filters.')).toBeInTheDocument()

    await userEvent.click(screen.getByText('Clear filters'))
    expect(screen.getAllByTestId('mission-card')).toHaveLength(2)
  })

  it('keeps the phase filter in the URL', async () => {
    state = { loading: false, error: null, missions: [mission('a', 'Active'), mission('b', 'Failed')] }
    renderPage('/missions?phase=Failed')
    expect(screen.getAllByTestId('mission-card').map((c) => c.textContent)).toEqual(['b'])
    const filters = screen.getByText('Phase:').nextElementSibling as HTMLElement
    await userEvent.click(within(filters).getByText('Active'))
    expect(screen.getByTestId('url-search')).toHaveTextContent('?phase=Active')
    await userEvent.click(screen.getByText(/Clear filters/))
    expect(screen.getByTestId('url-search').textContent).toBe('')
  })

  it('ignores an unknown phase in the URL', () => {
    state = { loading: false, error: null, missions: [mission('a', 'Active')] }
    renderPage('/missions?phase=Bogus')
    expect(screen.getAllByTestId('mission-card')).toHaveLength(1)
  })

  it('refreshes when the refresh button is clicked', async () => {
    renderPage()
    expect(refresh).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: /refresh/i }))
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('closes the wizard and refreshes after it creates a mission', async () => {
    renderPage()
    await userEvent.click(screen.getByRole('button', { name: /New Mission/ }))
    expect(screen.getByTestId('wizard')).toBeInTheDocument()
    await userEvent.click(screen.getByText('created'))
    expect(screen.queryByTestId('wizard')).toBeNull()
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('refreshes the list after a card delete', async () => {
    state = { missions: [mission('a', 'Succeeded')], loading: false, error: null }
    renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'del' }))
    expect(refresh).toHaveBeenCalledTimes(1)
  })
})
