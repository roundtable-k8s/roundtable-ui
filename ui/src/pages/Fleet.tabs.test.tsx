import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { FleetPage } from './Fleet'
import type { Knight } from '../hooks/useFleet'

const knights: Knight[] = [
  { name: 'galahad', domain: 'security', status: 'online', ready: true, restarts: 0, age: '1h', image: 'knight:latest', labels: {} },
]
vi.mock('../hooks/useFleet', () => ({ useFleet: () => ({ knights, loading: false, error: null, refresh: vi.fn() }) }))
vi.mock('../hooks/useWebSocket', () => ({ useWebSocket: () => ({ events: [] }) }))
vi.mock('../hooks/useKnightLoad', async (orig) => ({ ...(await orig<typeof import('../hooks/useKnightLoad')>()), useKnightLoad: () => new Map() }))
vi.mock('../hooks/useCards', () => ({ useCards: () => ({ cards: new Map(), loading: false, unavailable: false }) }))
vi.mock('../components/KnightDetailDrawer', () => ({
  KnightDetailDrawer: ({ knight }: { knight: Knight | null }) => (knight ? <div data-testid="drawer">{knight.name}</div> : null),
}))
const queuesMounted = vi.fn()
vi.mock('./Queues', () => ({ QueuesPage: () => { queuesMounted(); return <h2>Queues stub</h2> } }))

beforeEach(() => { queuesMounted.mockClear() })

describe('Fleet tabs', () => {
  it('shows the knights by default and does not mount the queues tab', () => {
    render(<MemoryRouter><FleetPage /></MemoryRouter>)
    expect(screen.getByRole('tab', { name: 'Knights', selected: true })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'galahad' })).toBeInTheDocument()
    expect(queuesMounted).not.toHaveBeenCalled()
  })

  it('shows the queues for ?tab=queues', () => {
    render(<MemoryRouter initialEntries={['/fleet?tab=queues']}><FleetPage /></MemoryRouter>)
    expect(screen.getByRole('tab', { name: 'Queues', selected: true })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Queues stub' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'galahad' })).toBeNull()
  })

  it('opens the drawer for ?knight= on the queues tab too', () => {
    render(<MemoryRouter initialEntries={['/fleet?tab=queues&knight=galahad']}><FleetPage /></MemoryRouter>)
    expect(screen.getByTestId('drawer')).toHaveTextContent('galahad')
  })
})
