import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { LivePage } from './Live'
import type { NatsEvent } from '../hooks/useWebSocket'

// Only the live feed, the fleet and the heavy panels are mocked; the stat
// numbers come from the page's own counting over parseEventData and
// resultFailureReason.
const ws = { events: [] as NatsEvent[], connected: true, subscribeTopic: () => () => {}, error: null as string | null, historyError: null as string | null }
vi.mock('../hooks/useWebSocket', () => ({ useWebSocket: () => ws }))
vi.mock('../hooks/useFleet', () => ({ useFleet: () => ({ knights: [], error: null }) }))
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

const renderAt = (url = '/live?tab=flow') => render(<MemoryRouter initialEntries={[url]}><LivePage /></MemoryRouter>)

beforeEach(() => {
  ws.events = known(); ws.connected = true; ws.error = null; ws.historyError = null
})

describe('LivePage statistics', () => {
  it('counts tasks, results, failures and result cost over every event, not just the 50 shown', () => {
    renderAt()
    expect(stat('Tasks')).toBe('56')
    expect(stat('Results')).toBe('4')
    expect(stat('Failures')).toBe('2')
    expect(stat('Cost')).toBe('$2.00')
    expect(screen.getByText('(60 events)')).toBeInTheDocument()
  })

  it('shows zeros and $0.0000 with no events', () => {
    ws.events = []
    renderAt()
    expect(stat('Tasks')).toBe('0')
    expect(stat('Results')).toBe('0')
    expect(stat('Failures')).toBe('0')
    expect(stat('Cost')).toBe('$0.0000')
  })

  it('follows the type filter', async () => {
    renderAt()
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

  it('leaves out events of another table', () => {
    renderAt('/live?tab=flow&table=alpha')
    expect(stat('Tasks')).toBe('56')
    expect(stat('Results')).toBe('3')
    expect(stat('Failures')).toBe('2')
    expect(stat('Cost')).toBe('$0.75')
  })
})
