import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render as rtlRender, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { MissionWizard } from './MissionWizard'
import { apiGet, apiPost } from '../lib/api'
import { resetPolledStore } from '../lib/polledStore'
import { WebSocketContext, type WebSocketState } from '../hooks/useWebSocket'

vi.mock('../lib/api', () => ({ apiGet: vi.fn(), apiPost: vi.fn().mockResolvedValue({}) }))

const idleSocket = {
  events: [], connected: false, error: null, historyError: null, clearEvents: () => {},
  subscribeTopic: () => () => {}, send: () => false,
} as unknown as WebSocketState

/** Renders the wizard and waits until the tables and cards have loaded. */
async function render(ui: ReactElement, tableCount = 2) {
  const out = rtlRender(<WebSocketContext.Provider value={idleSocket}>{ui}</WebSocketContext.Provider>)
  await waitFor(() => expect(screen.getByLabelText('Table').querySelectorAll('option')).toHaveLength(tableCount + 1))
  return out
}

const card = (table: string, knight: string, domain?: string, description?: string, tags?: string[]) =>
  ({ table, knight, live: true, stats: null, card: { name: knight, description, skills: [], roundtable: { domain, tags } } })
let tables: { name: string; plannerKnight?: string }[] = []
let cards: ReturnType<typeof card>[] = []

beforeEach(() => {
  resetPolledStore()
  tables = [{ name: 'fleet-a', plannerKnight: 'merlin' }, { name: 'fleet-b' }]
  cards = [
    card('fleet-a', 'galahad', 'security', 'Security analyst'),
    card('fleet-a', 'percival', 'code'),
    card('fleet-a', 'merlin', 'planning'),
    card('fleet-a', 'mission-x', 'tmp', undefined, ['mission']),
    card('fleet-b', 'lancelot', 'ops'),
  ]
  vi.mocked(apiGet).mockReset().mockImplementation((url: string) =>
    Promise.resolve(url.startsWith('/api/roundtables') ? tables : url.startsWith('/api/cards') ? { cards } : []) as never)
  vi.mocked(apiPost).mockReset().mockResolvedValue({})
})

const next = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: /next/i }))

async function fillBasics(user: ReturnType<typeof userEvent.setup>, table = 'fleet-a') {
  await user.type(screen.getByLabelText('Mission Name'), 'm1')
  await user.type(screen.getByLabelText('Objective'), 'do it')
  if (table) await user.selectOptions(screen.getByLabelText('Table'), table)
}

describe('MissionWizard planned mission', () => {
  it('creates a planned mission from a name, an objective and a table', async () => {
    const onCreated = vi.fn()
    const user = userEvent.setup()
    await render(<MissionWizard onClose={() => {}} onCreated={onCreated} />)
    await fillBasics(user)
    await next(user); await next(user); await next(user)
    await user.click(screen.getByRole('button', { name: /dispatch/i }))
    const [path, body] = vi.mocked(apiPost).mock.calls[0] as [string, any]
    expect(path).toBe('/api/missions')
    expect(body).toMatchObject({
      name: 'm1', objective: 'do it', roundTableRef: { name: 'fleet-a' },
      metaMission: true, recruitExisting: true, timeoutSeconds: 1800, ttlSeconds: 3600,
      retainResults: true, cleanupPolicy: 'Delete',
    })
    expect(body.knights).toBeUndefined()
    expect(body.planner.knightRef).toBeUndefined()
    expect(body.planner.timeoutSeconds).toBe(300)
    expect(body.planner.context).toBeUndefined()
    expect(onCreated).toHaveBeenCalledTimes(1)
  })

  it('has no meta-mission checkbox and no role field', async () => {
    const user = userEvent.setup()
    await render(<MissionWizard onClose={() => {}} onCreated={() => {}} />)
    expect(screen.queryByLabelText(/meta-mission/i)).toBeNull()
    await fillBasics(user)
    await next(user)
    expect(screen.queryByLabelText('Knight role')).toBeNull()
  })

  it('sends picked knights to the planner context and no spec.knights', async () => {
    const user = userEvent.setup()
    await render(<MissionWizard onClose={() => {}} onCreated={() => {}} />)
    await fillBasics(user)
    await next(user)
    await user.click(screen.getByLabelText(/galahad/))
    await user.click(screen.getByLabelText(/percival/))
    await next(user)
    await user.type(screen.getByLabelText('Additional Context (optional)'), 'be quick')
    expect(screen.getByLabelText(/existing knights/)).toBeChecked()
    expect(screen.getByLabelText(/existing knights/)).toBeDisabled()
    await next(user)
    await user.click(screen.getByRole('button', { name: /dispatch/i }))
    const body = vi.mocked(apiPost).mock.calls[0][1] as any
    expect(body.knights).toBeUndefined()
    expect(body.recruitExisting).toBe(true)
    expect(body.planner.context).toContain('galahad')
    expect(body.planner.context).toContain('percival')
    expect(body.planner.context).toContain('be quick')
  })

  it('lists only the chosen table\'s knights, without its planner or mission knights', async () => {
    const user = userEvent.setup()
    await render(<MissionWizard onClose={() => {}} onCreated={() => {}} />)
    await fillBasics(user)
    await next(user)
    expect(screen.getByLabelText(/galahad/)).toBeInTheDocument()
    expect(screen.getByText('Security analyst')).toBeInTheDocument()
    expect(screen.getByText(/security/)).toBeInTheDocument()
    expect(screen.queryByLabelText(/merlin/)).toBeNull()
    expect(screen.queryByLabelText(/mission-x/)).toBeNull()
    expect(screen.queryByLabelText(/lancelot/)).toBeNull()
  })

  it('clears the picks when the table changes', async () => {
    const user = userEvent.setup()
    await render(<MissionWizard onClose={() => {}} onCreated={() => {}} />)
    await fillBasics(user)
    await next(user)
    await user.click(screen.getByLabelText(/galahad/))
    await user.click(screen.getByRole('button', { name: /basics/i }))
    await user.selectOptions(screen.getByLabelText('Table'), 'fleet-b')
    await next(user)
    expect(screen.getByLabelText(/lancelot/)).not.toBeChecked()
    await user.click(screen.getByRole('button', { name: /basics/i }))
    await user.selectOptions(screen.getByLabelText('Table'), 'fleet-a')
    await next(user)
    expect(screen.getByLabelText(/galahad/)).not.toBeChecked()
  })

  it('offers the table\'s knights as planner knight', async () => {
    const user = userEvent.setup()
    await render(<MissionWizard onClose={() => {}} onCreated={() => {}} />)
    await fillBasics(user)
    await next(user); await next(user)
    const select = screen.getByLabelText('Planner Knight (optional)')
    expect(select).toHaveValue('')
    await user.selectOptions(select, 'merlin')
    await next(user)
    await user.click(screen.getByRole('button', { name: /dispatch/i }))
    expect((vi.mocked(apiPost).mock.calls[0][1] as any).planner.knightRef).toEqual({ name: 'merlin' })
  })

  it('preselects the default table and the only table', async () => {
    const { unmount } = await render(<MissionWizard onClose={() => {}} onCreated={() => {}} defaultTable="fleet-b" />)
    expect(screen.getByLabelText('Table')).toHaveValue('fleet-b')
    unmount()
    resetPolledStore()
    tables = [{ name: 'only' }]
    await render(<MissionWizard onClose={() => {}} onCreated={() => {}} />, 1)
    expect(screen.getByLabelText('Table')).toHaveValue('only')
  })
})

describe('MissionWizard validation', () => {
  it('blocks the step without a table, with a message at the field', async () => {
    const user = userEvent.setup()
    await render(<MissionWizard onClose={() => {}} onCreated={() => {}} />)
    await fillBasics(user, '')
    await user.click(screen.getByLabelText('Table'))
    await user.tab()
    expect(screen.getByText('Choose a table')).toBeInTheDocument()
    expect(screen.getByLabelText('Table')).toHaveAttribute('aria-describedby', 'wiz-err-table')
    expect(screen.getByRole('button', { name: /next/i })).toBeDisabled()
    expect(apiPost).not.toHaveBeenCalled()
  })

  it('blocks a planner timeout of 1801 s', async () => {
    const user = userEvent.setup()
    await render(<MissionWizard onClose={() => {}} onCreated={() => {}} />)
    await fillBasics(user)
    await next(user); await next(user)
    const t = screen.getByLabelText('Timeout (s)')
    await user.clear(t)
    await user.type(t, '1801')
    expect(screen.getByText('Planner timeout must be between 60 and 1800 seconds')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /next/i })).toBeDisabled()
  })

  it('blocks a mission timeout not above the planner timeout', async () => {
    const user = userEvent.setup()
    await render(<MissionWizard onClose={() => {}} onCreated={() => {}} />)
    await fillBasics(user)
    const t = screen.getByLabelText('Timeout (seconds)')
    await user.clear(t)
    await user.type(t, '300')
    expect(screen.getByText('Timeout must be longer than the planner timeout')).toBeInTheDocument()
    expect(screen.getByLabelText('Timeout (seconds)')).toHaveAttribute('aria-describedby', 'wiz-err-timeout')
    expect(screen.getByRole('button', { name: /next/i })).toBeDisabled()
  })

  it('cannot reach Review with an empty name, and posts nothing', async () => {
    const user = userEvent.setup()
    await render(<MissionWizard onClose={() => {}} onCreated={() => {}} />)
    await user.type(screen.getByLabelText('Objective'), 'do it')
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /next/i })).toBeDisabled()
    expect(apiPost).not.toHaveBeenCalled()
  })

  it('shows a message for a cleared TTL and blocks the steps after it', async () => {
    const user = userEvent.setup()
    await render(<MissionWizard onClose={() => {}} onCreated={() => {}} />)
    await fillBasics(user)
    await user.clear(screen.getByLabelText('TTL (seconds)'))
    expect(screen.getByText('TTL must be between 60 and 604800 seconds')).toBeInTheDocument()
    expect(screen.getByLabelText('TTL (seconds)')).toHaveAttribute('aria-describedby', 'wiz-err-ttl')
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled()
  })
})

describe('MissionWizard step indicator', () => {
  it('exposes the steps as a list and moves aria-current on Next', async () => {
    const user = userEvent.setup()
    await render(<MissionWizard onClose={() => {}} onCreated={() => {}} />)
    const list = screen.getByRole('list', { name: 'Mission steps' })
    expect(list.querySelectorAll('li')).toHaveLength(4)
    expect(screen.getByRole('button', { name: /basics/i })).toHaveAttribute('aria-current', 'step')
    await fillBasics(user)
    await next(user)
    expect(screen.getByRole('button', { name: /knights/i })).toHaveAttribute('aria-current', 'step')
    expect(screen.getByRole('button', { name: /basics.*\(complete\)/i })).toBeInTheDocument()
  })

  it('explains a step blocked by an invalid earlier step', async () => {
    const user = userEvent.setup()
    await render(<MissionWizard onClose={() => {}} onCreated={() => {}} />)
    await user.type(screen.getByLabelText('Objective'), 'do it')
    const review = screen.getByRole('button', { name: /review/i })
    expect(review).toBeDisabled()
    expect(review).toHaveAccessibleDescription('Fix the earlier step first')
    expect(screen.getByRole('button', { name: /basics.*\(has errors\)/i })).toBeInTheDocument()
  })
})

describe('MissionWizard layout and submit errors', () => {
  it('stacks the budget, TTL and timeout fields on one column by default', async () => {
    await render(<MissionWizard onClose={() => {}} onCreated={() => {}} />)
    const grid = screen.getByLabelText(/Cost Budget/).closest('.grid')!
    expect(grid.className).toContain('grid-cols-1')
    expect(grid.className).toContain('sm:grid-cols-3')
  })

  it('shows the error and does not call onCreated when the POST is rejected', async () => {
    vi.mocked(apiPost).mockRejectedValue(new Error('quota exceeded'))
    const onCreated = vi.fn()
    const user = userEvent.setup()
    await render(<MissionWizard onClose={() => {}} onCreated={onCreated} />)
    await fillBasics(user)
    await next(user); await next(user); await next(user)
    await user.click(screen.getByRole('button', { name: /dispatch/i }))
    expect(await screen.findByText('quota exceeded')).toBeInTheDocument()
    expect(onCreated).not.toHaveBeenCalled()
  })
})
