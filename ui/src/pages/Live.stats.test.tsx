import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { LivePage } from './Live'
import { WebSocketProvider } from '../hooks/useWebSocket'
import type { NatsEvent } from '../hooks/useWebSocket'

// The page runs on the real useWebSocket/useFleet hooks; their requests are
// stubbed: /api/tasks serves the event history, /api/fleet an empty fleet and
// the socket never opens. Only the heavy panels are mocked.
let history: NatsEvent[] = []
class FakeWS {
  onopen: (() => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  onmessage: (() => void) | null = null
  send() {}
  close() {}
}
vi.mock('../components/FleetGraph', () => ({ FleetGraph: () => <div data-testid="graph" /> }))
vi.mock('../components/KnightDetailDrawer', () => ({ KnightDetailDrawer: () => null }))
vi.mock('../components/TaskActivityPanel', () => ({ TaskActivityPanel: () => null }))

const task = (n: number, data: unknown = { task: `task ${n}` }): NatsEvent => ({
  type: 'task', subject: `fleet.tasks.security.t${n}`, timestamp: '2026-11-24T10:00:00Z', data,
})
const result = (n: number, data: unknown, table?: string): NatsEvent => ({
  type: 'result', subject: `fleet.results.r${n}`, timestamp: '2026-11-24T10:00:00Z', data, ...(table ? { table } : {}),
})

/** 56 tasks (more than the 50 messages the feed shows) and 4 results. */
function known(): NatsEvent[] {
  return [
    result(1, { knight: 'Galahad', success: true, result: 'ok', cost: 0.5 }),
    // A JSON string payload is parsed: a failure costing $0.25.
    result(2, JSON.stringify({ knight: 'Galahad', success: false, result: 'boom', cost: 0.25 })),
    // A failure with no text still counts; a string cost does not add.
    result(3, { knight: 'Galahad', success: false, cost: '9' }),
    // Lives in table beta.
    result(4, { knight: 'Galahad', success: true, result: 'ok', cost: 1.25 }, 'beta'),
    // A task's cost is not counted.
    task(0, { task: 'costed task', cost: 100 }),
    ...Array.from({ length: 55 }, (_, i) => task(i + 1)),
  ]
}

/** The value shown on the stat card with this label. */
const stat = (label: string) => screen.getByText(label, { selector: 'p' }).parentElement!.nextElementSibling!.textContent

const renderAt = (url = '/live?tab=flow') => render(<MemoryRouter initialEntries={[url]}><WebSocketProvider><LivePage /></WebSocketProvider></MemoryRouter>)

const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }))
const fetchMock = vi.fn((input: RequestInfo | URL) => {
  const url = String(input)
  if (url.startsWith('/api/tasks')) return json({ results: history })
  return json([])
})

beforeEach(() => {
  history = known()
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('WebSocket', FakeWS)
})
afterEach(() => { vi.unstubAllGlobals() })

describe('LivePage statistics', () => {
  it('counts tasks, results, failures and result cost over every event, not just the 50 shown', async () => {
    renderAt()
    expect(await screen.findByText('(60 events)')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/tasks', expect.anything())
    expect(stat('Tasks')).toBe('56')
    expect(stat('Results')).toBe('4')
    expect(stat('Failures')).toBe('2')
    expect(stat('Cost')).toBe('$2.00')
  })

  it('shows zeros and $0.0000 with no events', async () => {
    history = []
    renderAt()
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/tasks', expect.anything()))
    expect(stat('Tasks')).toBe('0')
    expect(stat('Results')).toBe('0')
    expect(stat('Failures')).toBe('0')
    expect(stat('Cost')).toBe('$0.0000')
  })

  it('follows the type filter', async () => {
    renderAt()
    await screen.findByText('(60 events)')
    await userEvent.selectOptions(screen.getByLabelText('Filter by type'), 'result')
    expect(stat('Tasks')).toBe('0')
    expect(stat('Results')).toBe('4')
    expect(stat('Failures')).toBe('2')
    expect(stat('Cost')).toBe('$2.00')
    await userEvent.selectOptions(screen.getByLabelText('Filter by type'), 'task')
    expect(stat('Tasks')).toBe('56')
    expect(stat('Results')).toBe('0')
    expect(stat('Failures')).toBe('0')
    expect(stat('Cost')).toBe('$0.0000')
  })

  it('leaves out events of another table', async () => {
    renderAt('/live?tab=flow&table=alpha')
    await waitFor(() => expect(stat('Results')).toBe('3'))
    expect(stat('Tasks')).toBe('56')
    expect(stat('Results')).toBe('3')
    expect(stat('Failures')).toBe('2')
    expect(stat('Cost')).toBe('$0.75')
  })
})
