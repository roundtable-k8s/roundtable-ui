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

type User = ReturnType<typeof userEvent.setup>
const dispatchBody = async (user: User) => {
  await user.click(screen.getByRole('button', { name: /dispatch/i }))
  return vi.mocked(apiPost).mock.calls[0][1] as any
}
const Wizard = (props: Partial<React.ComponentProps<typeof MissionWizard>> = {}) =>
  <MissionWizard onClose={() => {}} onCreated={() => {}} {...props} />

describe('MissionWizard knight options', () => {
  it('lists the table knights sorted by name and hides the planner-tagged ones', async () => {
    cards = [
      card('fleet-a', 'zed', 'z'), card('fleet-a', 'abel', 'a'), card('fleet-a', 'merlin'),
      card('fleet-a', 'planner-y', 'p', undefined, ['planner']), card('fleet-a', 'kay', 'k'),
    ]
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user)
    const names = screen.getAllByRole('checkbox').map(c => c.id)
    expect(names).toEqual(['wiz-knight-abel', 'wiz-knight-kay', 'wiz-knight-zed'])
    expect(screen.getByText(/pick knights of fleet-a/)).toBeInTheDocument()
  })

  it('shows domain and description only when a knight has them', async () => {
    cards = [card('fleet-a', 'bare'), card('fleet-a', 'rich', 'ops', 'Does ops')]
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user)
    const bare = screen.getByLabelText(/bare/).closest('div')!
    expect(bare.textContent).toBe('bare')
    const rich = screen.getByLabelText(/rich/).closest('div')!
    expect(rich.textContent).toBe('rich · opsDoes ops')
  })

  it('says when the table has no knights to pick', async () => {
    tables = [{ name: 'fleet-a' }, { name: 'empty' }]
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user, 'empty')
    await next(user)
    expect(screen.getByText('No knights to pick in empty.')).toBeInTheDocument()
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
  })

  it('unchecks a knight that was picked and drops it from the plan hint', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user)
    await user.click(screen.getByLabelText(/galahad/))
    await user.click(screen.getByLabelText(/percival/))
    await user.click(screen.getByLabelText(/galahad/))
    expect(screen.getByLabelText(/galahad/)).not.toBeChecked()
    expect(screen.getByLabelText(/percival/)).toBeChecked()
    await next(user); await next(user)
    expect(screen.getByText('percival')).toBeInTheDocument()
    const body = await dispatchBody(user)
    expect(body.planner.context).toBe('Use these existing knights in the plan: percival.')
  })

  it('unlocks the existing-knights checkbox once the last pick is removed', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user)
    await user.click(screen.getByLabelText(/galahad/))
    await user.click(screen.getByLabelText(/galahad/))
    await next(user)
    expect(screen.getByLabelText(/existing knights/)).toBeEnabled()
    expect(screen.getByLabelText(/existing knights/)).toBeChecked()
  })

  it('offers the table\'s knights, sorted, plus nothing from other tables, as planner knight', async () => {
    cards = [card('fleet-a', 'zed'), card('fleet-a', 'abel'), card('fleet-b', 'lancelot')]
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user); await next(user)
    const opts = Array.from(screen.getByLabelText('Planner Knight (optional)').querySelectorAll('option')).map(o => o.textContent)
    expect(opts).toEqual(['table planner (default)', 'abel', 'zed'])
  })

  it('clears the planner knight when the table changes', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user); await next(user)
    await user.selectOptions(screen.getByLabelText('Planner Knight (optional)'), 'merlin')
    await user.click(screen.getByRole('button', { name: /basics/i }))
    await user.selectOptions(screen.getByLabelText('Table'), 'fleet-b')
    await next(user); await next(user)
    expect(screen.getByLabelText('Planner Knight (optional)')).toHaveValue('')
  })

  it('keeps a preselected table that is not in the list as an option', async () => {
    await render(<Wizard defaultTable="ghost" />, 3)
    const opts = Array.from(screen.getByLabelText('Table').querySelectorAll('option')).map(o => o.textContent)
    expect(opts).toEqual(['Choose a table…', 'ghost', 'fleet-a', 'fleet-b'])
    expect(screen.getByLabelText('Table')).toHaveValue('ghost')
  })

  it('sorts the table options by name', async () => {
    tables = [{ name: 'b' }, { name: 'c' }, { name: 'a' }]
    await render(<Wizard />, 3)
    const opts = Array.from(screen.getByLabelText('Table').querySelectorAll('option')).map(o => o.textContent)
    expect(opts).toEqual(['Choose a table…', 'a', 'b', 'c'])
  })

  it('uses a text input for the table when none are known', async () => {
    tables = []
    rtlRender(<WebSocketContext.Provider value={idleSocket}><Wizard /></WebSocketContext.Provider>)
    const user = userEvent.setup()
    const input = await screen.findByPlaceholderText('e.g. fleet-a')
    await user.type(input, 'x')
    await user.tab()
    expect(input).toHaveValue('x')
    await user.type(screen.getByLabelText('Mission Name'), 'm1')
    await user.type(screen.getByLabelText('Objective'), 'o')
    await next(user); await next(user); await next(user)
    expect(screen.getByText('x')).toBeInTheDocument()
  })
})

describe('MissionWizard submitted body', () => {
  it('sends every advanced option as typed', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    const budget = screen.getByLabelText(/Cost Budget/)
    await user.clear(budget); await user.type(budget, ' 2.50 ')
    const ttl = screen.getByLabelText('TTL (seconds)')
    await user.clear(ttl); await user.type(ttl, '120')
    const to = screen.getByLabelText('Timeout (seconds)')
    await user.clear(to); await user.type(to, '900')
    await next(user); await next(user)
    await user.type(screen.getByLabelText(/Success Criteria/), 'all green')
    await user.type(screen.getByLabelText(/Briefing/), 'read the docs')
    await user.selectOptions(screen.getByLabelText('Cleanup Policy'), 'Retain')
    await user.click(screen.getByLabelText(/existing knights/))
    await user.click(screen.getByLabelText(/Retain results/))
    await user.selectOptions(screen.getByLabelText('Planner Knight (optional)'), 'galahad')
    const pt = screen.getByLabelText('Timeout (s)')
    await user.clear(pt); await user.type(pt, '120')
    const mc = screen.getByLabelText('Max Chains')
    await user.clear(mc); await user.type(mc, '3')
    const mk = screen.getByLabelText('Max Knights')
    await user.clear(mk); await user.type(mk, '7')
    await user.type(screen.getByLabelText(/Additional Context/), '  extra  ')
    await user.click(screen.getByLabelText(/Allow skill generation/))
    await next(user)
    expect(screen.getByText('$ 2.50')).toBeInTheDocument()
    expect(screen.getByText('Retain')).toBeInTheDocument()
    expect(screen.getByText('No')).toBeInTheDocument()
    expect(screen.getByText('(planner chooses)')).toBeInTheDocument()
    expect(screen.getByText('Planned (max 3 chains, 7 knights)')).toBeInTheDocument()
    expect(screen.getByText('m1')).toBeInTheDocument()
    expect(screen.getByText('do it')).toBeInTheDocument()
    expect(screen.getByText('fleet-a')).toBeInTheDocument()
    const body = await dispatchBody(user)
    expect(body).toEqual({
      name: 'm1', objective: 'do it', roundTableRef: { name: 'fleet-a' }, costBudgetUSD: '2.50',
      ttlSeconds: 120, timeoutSeconds: 900, metaMission: true,
      successCriteria: 'all green', briefing: 'read the docs', cleanupPolicy: 'Retain',
      recruitExisting: false, retainResults: false,
      planner: {
        knightRef: { name: 'galahad' }, timeoutSeconds: 120, context: 'extra',
        allowSkillGeneration: true, maxChains: 3, maxKnights: 7,
      },
    })
  })

  it('omits empty optional fields and keeps the defaults', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user); await next(user); await next(user)
    expect(screen.getByText('Yes')).toBeInTheDocument()
    expect(screen.getByText('(planner chooses)')).toBeInTheDocument()
    expect(screen.getByText('Planned (max 5 chains, 10 knights)')).toBeInTheDocument()
    expect(screen.getByText('$1.00')).toBeInTheDocument()
    const body = await dispatchBody(user)
    expect(body.successCriteria).toBeUndefined()
    expect(body.briefing).toBeUndefined()
    expect(body.planner).toEqual({
      knightRef: undefined, timeoutSeconds: 300, context: undefined,
      allowSkillGeneration: false, maxChains: 5, maxKnights: 10,
    })
    expect(body.costBudgetUSD).toBe('1.00')
  })

  it('shows the picked knights on the review step', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user)
    await user.click(screen.getByLabelText(/galahad/))
    await user.click(screen.getByLabelText(/percival/))
    await next(user); await next(user)
    expect(screen.getByText('galahad, percival')).toBeInTheDocument()
  })

  it('sends recruitExisting false when the flag ends unchecked and nothing is picked', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user); await next(user)
    await user.click(screen.getByLabelText(/existing knights/))
    expect(screen.getByLabelText(/existing knights/)).not.toBeChecked()
    await user.click(screen.getByLabelText(/existing knights/))
    expect(screen.getByLabelText(/existing knights/)).toBeChecked()
    await user.click(screen.getByLabelText(/existing knights/))
    await next(user)
    expect((await dispatchBody(user)).recruitExisting).toBe(false)
  })

  it('ignores a whitespace-only planner knight and context', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user); await next(user)
    await user.type(screen.getByLabelText(/Additional Context/), '   ')
    await next(user)
    const body = await dispatchBody(user)
    expect(body.planner.context).toBeUndefined()
    expect(body.planner.knightRef).toBeUndefined()
  })

  it('does not post while a field of an earlier step is invalid', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user); await next(user); await next(user)
    await user.click(screen.getByRole('button', { name: /basics/i }))
    await user.clear(screen.getByLabelText('Mission Name'))
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled()
    expect(apiPost).not.toHaveBeenCalled()
  })

  it('disables Dispatch and shows progress while posting, then recovers after an error', async () => {
    let reject!: (e: unknown) => void
    vi.mocked(apiPost).mockReturnValueOnce(new Promise((_, r) => { reject = r }) as never)
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user); await next(user); await next(user)
    await user.click(screen.getByRole('button', { name: /dispatch/i }))
    const busy = await screen.findByRole('button', { name: 'Dispatching...' })
    expect(busy).toBeDisabled()
    reject('boom')
    expect(await screen.findByText('Failed to create mission')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Dispatch Mission' })).toBeEnabled()
    // retry clears the old error
    let resolve!: (v: unknown) => void
    vi.mocked(apiPost).mockReturnValueOnce(new Promise(r => { resolve = r }) as never)
    await user.click(screen.getByRole('button', { name: /dispatch/i }))
    await waitFor(() => expect(screen.queryByText('Failed to create mission')).toBeNull())
    resolve({})
  })

  it('re-enables Dispatch after a successful post too', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user); await next(user); await next(user)
    await user.click(screen.getByRole('button', { name: /dispatch/i }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Dispatch Mission' })).toBeEnabled())
  })
})

describe('MissionWizard navigation and field errors', () => {
  it('Cancel closes and Back goes one step back', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    await render(<Wizard onClose={onClose} />)
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
    await user.click(screen.getByRole('button', { name: /cancel/i }))
    expect(onClose).toHaveBeenCalledTimes(1)
    await fillBasics(user)
    await next(user)
    expect(screen.getByRole('button', { name: /knights/i })).toHaveAttribute('aria-current', 'step')
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('button', { name: /basics/i })).toHaveAttribute('aria-current', 'step')
    expect(screen.getByLabelText('Mission Name')).toBeInTheDocument()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: /dispatch/i })).toBeNull()
  })

  it('shows the content of exactly the current step', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    expect(screen.queryByText('Advanced Options')).toBeNull()
    await next(user)
    expect(screen.queryByLabelText('Mission Name')).toBeNull()
    expect(screen.queryByText('Advanced Options')).toBeNull()
    await next(user)
    expect(screen.getByText('Advanced Options')).toBeInTheDocument()
    expect(screen.queryByLabelText('Mission Name')).toBeNull()
    expect(screen.queryByText('Mission Summary')).toBeNull()
    await next(user)
    expect(screen.getByText('Mission Summary')).toBeInTheDocument()
    expect(screen.queryByText('Advanced Options')).toBeNull()
    expect(screen.queryByRole('button', { name: /next/i })).toBeNull()
  })

  it('jumps to a step from the indicator and marks the earlier ones complete', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await user.click(screen.getByRole('button', { name: 'Review' }))
    expect(screen.getByText('Mission Summary')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Review' })).toHaveAttribute('aria-current', 'step')
    expect(screen.getByRole('button', { name: /advanced.*\(complete\)/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /basics.*\(complete\)/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Review' })).not.toHaveAttribute('title')
  })

  it('does not mark the current or later steps complete and has no hint on a valid step', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    expect(screen.getByRole('button', { name: 'Basics' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Knights' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Knights' })).not.toHaveAttribute('title')
    expect(screen.getByRole('button', { name: 'Knights' })).not.toHaveAttribute('aria-describedby')
    await next(user)
    expect(screen.getByRole('button', { name: 'Knights' })).not.toHaveAccessibleName(/complete/)
  })

  it('blocks only the steps after an invalid one and titles them', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await user.type(screen.getByLabelText('Objective'), 'do it')
    expect(screen.getByRole('button', { name: /basics/i })).toBeEnabled()
    const knights = screen.getByRole('button', { name: /knights/i })
    expect(knights).toBeDisabled()
    expect(knights).toHaveAttribute('title', 'Fix the earlier step first')
    expect(knights).toHaveAttribute('aria-describedby')
  })

  it('flags an invalid planner step on the Advanced tab', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user); await next(user)
    const mc = screen.getByLabelText('Max Chains')
    await user.clear(mc); await user.type(mc, '21')
    expect(screen.getByRole('button', { name: /advanced.*\(has errors\)/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /knights/i })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled()
  })

  it('shows each field error only after the field was touched, with its own id', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    expect(screen.queryByText(/Name must be/)).toBeNull()
    await user.click(screen.getByLabelText('Mission Name'))
    await user.tab()
    expect(screen.getByText(/Name must be/)).toBeInTheDocument()
    expect(screen.getByLabelText('Mission Name')).toHaveAttribute('aria-describedby', 'wiz-err-name')
    expect(screen.queryByText(/Objective must be/)).toBeNull()
    await user.click(screen.getByLabelText('Objective'))
    await user.tab()
    expect(screen.getByText(/Objective must be/)).toBeInTheDocument()
    expect(screen.getByLabelText('Objective')).toHaveAttribute('aria-describedby', 'wiz-err-objective')
  })

  it('shows the budget, TTL and timeout errors on blur', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    for (const [label, id, text] of [
      [/Cost Budget/, 'wiz-err-costBudgetUSD', /Budget must be/],
      ['TTL (seconds)', 'wiz-err-ttl', /TTL must be/],
      ['Timeout (seconds)', 'wiz-err-timeout', /Timeout must be between/],
    ] as const) {
      const el = screen.getByLabelText(label)
      await user.clear(el)
      await user.tab()
      expect(screen.getByText(text)).toBeInTheDocument()
      expect(el).toHaveAttribute('aria-describedby', id)
    }
  })

  it('shows the table error as soon as the table is changed to none', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await user.selectOptions(screen.getByLabelText('Table'), 'fleet-a')
    await user.selectOptions(screen.getByLabelText('Table'), '')
    expect(screen.getByText('Choose a table')).toBeInTheDocument()
  })

  it('shows the planner field errors on blur with their ids', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user); await next(user)
    for (const [label, id, text] of [
      ['Timeout (s)', 'wiz-err-planner-timeout', /Planner timeout must be/],
      ['Max Chains', 'wiz-err-planner-maxChains', /Max chains must be/],
      ['Max Knights', 'wiz-err-planner-maxKnights', /Max knights must be/],
    ] as const) {
      const el = screen.getByLabelText(label)
      expect(screen.queryByText(text)).toBeNull()
      await user.clear(el)
      await user.tab()
      expect(screen.getByText(text)).toBeInTheDocument()
      expect(el).toHaveAttribute('aria-describedby', id)
    }
  })

  it('shows a planner field error as soon as an invalid value is typed', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user); await next(user)
    // typing marks the field touched, so the error shows without a blur
    const mk = screen.getByLabelText('Max Knights')
    await user.type(mk, '0')
    expect(screen.getByText(/Max knights must be/)).toBeInTheDocument()
  })

  it('keeps typed text in the optional advanced fields', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user); await next(user)
    await user.type(screen.getByLabelText(/Success Criteria/), 'abc')
    await user.type(screen.getByLabelText(/Briefing/), 'def')
    await user.type(screen.getByLabelText(/Additional Context/), 'ghi')
    expect(screen.getByLabelText(/Success Criteria/)).toHaveValue('abc')
    expect(screen.getByLabelText(/Briefing/)).toHaveValue('def')
    expect(screen.getByLabelText(/Additional Context/)).toHaveValue('ghi')
    expect(screen.getByLabelText('Cleanup Policy')).toHaveValue('Delete')
    expect(screen.getByLabelText(/Retain results/)).toBeChecked()
    expect(screen.getByLabelText(/Allow skill generation/)).not.toBeChecked()
  })

  it('shows the table the review will use, or (none) never', async () => {
    tables = [{ name: 'only' }]
    const user = userEvent.setup()
    await render(<Wizard />, 1)
    await user.type(screen.getByLabelText('Mission Name'), 'm1')
    await user.type(screen.getByLabelText('Objective'), 'o')
    await next(user); await next(user); await next(user)
    expect(screen.getByText('only')).toBeInTheDocument()
    expect(screen.queryByText('(none)')).toBeNull()
    expect((await dispatchBody(user)).roundTableRef).toEqual({ name: 'only' })
  })
})

describe('MissionWizard initial state', () => {
  it('starts with empty text fields, no planner knight and the default flags', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    expect(screen.getByLabelText('Mission Name')).toHaveValue('')
    expect(screen.getByLabelText('Objective')).toHaveValue('')
    await fillBasics(user)
    await next(user)
    expect(screen.getByLabelText(/galahad/)).not.toBeChecked()
    await next(user)
    expect(screen.getByLabelText(/Success Criteria/)).toHaveValue('')
    expect(screen.getByLabelText(/Briefing/)).toHaveValue('')
    expect(screen.getByLabelText('Planner Knight (optional)')).toHaveValue('')
    expect(screen.getByLabelText(/existing knights/)).toBeEnabled()
    expect(screen.getByLabelText(/existing knights/)).toBeChecked()
    expect(screen.getByLabelText(/Allow skill generation/)).not.toBeChecked()
    expect(screen.getByLabelText(/Additional Context/)).toHaveValue('')
  })
})

describe('MissionWizard knights of the chosen table', () => {
  it('hides the planner knight of the chosen table only, not a knight of that name elsewhere', async () => {
    cards = [card('fleet-a', 'merlin', 'planning'), card('fleet-b', 'merlin', 'ops'), card('fleet-b', 'kay', 'k')]
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user, 'fleet-b')
    await next(user)
    expect(screen.getByLabelText(/merlin/)).toBeInTheDocument()
    expect(screen.getByLabelText(/kay/)).toBeInTheDocument()
  })

  it('lists the knights of a table typed in because no tables are known', async () => {
    tables = []
    cards = [card('x', 'kay', 'k'), card('y', 'lancelot')]
    rtlRender(<WebSocketContext.Provider value={idleSocket}><Wizard /></WebSocketContext.Provider>)
    const user = userEvent.setup()
    await user.type(await screen.findByPlaceholderText('e.g. fleet-a'), 'x')
    await user.type(screen.getByLabelText('Mission Name'), 'm1')
    await user.type(screen.getByLabelText('Objective'), 'o')
    await next(user)
    expect(await screen.findByLabelText(/kay/)).toBeInTheDocument()
    expect(screen.queryByLabelText(/lancelot/)).toBeNull()
  })

  it('shows a knight\'s description in its own element and adds no empty one for a bare knight', async () => {
    cards = [card('fleet-a', 'bare'), card('fleet-a', 'rich', 'ops', 'Does ops')]
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user)
    expect(screen.getByText('Does ops').tagName).toBe('SPAN')
    expect(screen.getByLabelText(/bare/).closest('div')!.querySelectorAll('span')).toHaveLength(1)
  })

  it('keeps the existing knights recruited when knights are picked after the box was unchecked', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user); await next(user)
    await user.click(screen.getByLabelText(/existing knights/))
    expect(screen.getByLabelText(/existing knights/)).not.toBeChecked()
    await user.click(screen.getByRole('button', { name: /knights/i }))
    await user.click(screen.getByLabelText(/galahad/))
    await user.click(screen.getByRole('button', { name: /advanced/i }))
    expect(screen.getByLabelText(/existing knights/)).toBeChecked()
    expect(screen.getByLabelText(/existing knights/)).toBeDisabled()
    await next(user)
    expect((await dispatchBody(user)).recruitExisting).toBe(true)
  })

  it('writes the picked knights, comma separated, then a blank line, then the extra context', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user)
    await user.click(screen.getByLabelText(/galahad/))
    await user.click(screen.getByLabelText(/percival/))
    await next(user)
    await user.type(screen.getByLabelText(/Additional Context/), ' be quick ')
    await next(user)
    expect((await dispatchBody(user)).planner.context).toBe(
      'Use these existing knights in the plan: galahad, percival.\n\nbe quick')
  })
})

describe('MissionWizard step indicator state', () => {
  it('marks only the current step with aria-current', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user)
    const current = screen.getAllByRole('button').filter(b => b.getAttribute('aria-current') === 'step')
    expect(current.map(b => b.textContent?.trim())).toEqual(['Knights'])
  })

  it('flags only the step that has the error, spelled out in the tab text', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    // a Basics error: only Basics is flagged
    await user.type(screen.getByLabelText('Objective'), 'do it')
    const tab = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) }).textContent
    expect(tab('Basics')).toBe('Basics (has errors)')
    expect(tab('Knights')).toBe('Knights ')
    expect(tab('Advanced')).toBe('Advanced ')
    expect(tab('Review')).toBe('Review')
  })

  it('flags only the Advanced step for a planner error and calls the earlier steps complete', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user); await next(user)
    const mc = screen.getByLabelText('Max Chains')
    await user.clear(mc); await user.type(mc, '21')
    const tab = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) }).textContent
    expect(tab('Basics')).toBe('Basics (complete)')
    expect(tab('Knights')).toBe('Knights (complete)')
    expect(tab('Advanced')).toBe('Advanced (has errors)')
    expect(tab('Review')).toBe('Review')
  })

  it('does not close on Escape', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    await render(<Wizard onClose={onClose} />)
    await user.keyboard('{Escape}')
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('MissionWizard blur and review details', () => {
  it('shows the table error and its id when the typed table is left empty', async () => {
    tables = []
    rtlRender(<WebSocketContext.Provider value={idleSocket}><Wizard /></WebSocketContext.Provider>)
    const user = userEvent.setup()
    const input = await screen.findByPlaceholderText('e.g. fleet-a')
    expect(screen.queryByText('Choose a table')).toBeNull()
    await user.click(input)
    await user.tab()
    expect(screen.getByText('Choose a table')).toBeInTheDocument()
    expect(input).toHaveAttribute('aria-describedby', 'wiz-err-table')
  })

  it('shows the timeout error on blur when a planner change made it invalid', async () => {
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user); await next(user)
    const pt = screen.getByLabelText('Timeout (s)')
    await user.clear(pt); await user.type(pt, '1800')
    await user.click(screen.getByRole('button', { name: /basics/i }))
    expect(screen.queryByText('Timeout must be longer than the planner timeout')).toBeNull()
    await user.click(screen.getByLabelText('Timeout (seconds)'))
    await user.tab()
    expect(screen.getByText('Timeout must be longer than the planner timeout')).toBeInTheDocument()
  })

  it('shows no error banner on Review until a post fails, then shows it as an alert', async () => {
    vi.mocked(apiPost).mockRejectedValue(new Error('quota exceeded'))
    const user = userEvent.setup()
    await render(<Wizard />)
    await fillBasics(user)
    await next(user); await next(user); await next(user)
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: /dispatch/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent('quota exceeded')
  })
})
