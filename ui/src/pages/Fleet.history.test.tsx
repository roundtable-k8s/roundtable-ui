import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { FleetPage } from './Fleet'
import type { Knight } from '../hooks/useFleet'

const knights: Knight[] = [{ name: 'galahad', domain: 'security', status: 'online', ready: true, restarts: 0, age: '1h', image: 'knight:latest', labels: {} }]
vi.mock('../hooks/useFleet', () => ({ useFleet: () => ({ knights, loading: false, error: null, refresh: vi.fn() }) }))
vi.mock('../hooks/useWebSocket', () => ({ useWebSocket: () => ({ events: [] }) }))
vi.mock('../hooks/useKnightLoad', async (orig) => ({ ...(await orig<typeof import('../hooks/useKnightLoad')>()), useKnightLoad: () => new Map() }))
vi.mock('../hooks/useCards', () => ({ useCards: () => ({ cards: new Map(), loading: false, unavailable: false }) }))

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('Fleet page with history not configured (#754)', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn((url: string) =>
      Promise.resolve(url === '/api/history' ? json({ error: 'history is not configured (PROMETHEUS_URL is unset)' }, 503) : json({}, 404))))
  })

  it('opens the drawer without any trend charts', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><FleetPage /></MemoryRouter>)
    await user.click(screen.getByRole('heading', { level: 3, name: 'galahad' }))
    const dialog = await screen.findByRole('dialog', { name: 'galahad details' })
    expect(within(dialog).getByRole('heading', { level: 2, name: 'galahad' })).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: /Chat/ })).toHaveAttribute('href', '/talk?tab=chat&knight=galahad')
    await waitFor(() => expect((fetch as ReturnType<typeof vi.fn>).mock.calls.some((c) => c[0] === '/api/history')).toBe(true))
    expect(screen.queryByText('Trends')).toBeNull()
    expect(screen.queryByText('Task duration')).toBeNull()
    expect(screen.queryByText('Queue wait')).toBeNull()
  })
})
