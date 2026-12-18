import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { MessageFlowPage } from './MessageFlow'
import type { NatsEvent } from '../hooks/useWebSocket'
import type { Knight } from '../hooks/useFleet'

const ws = { events: [] as NatsEvent[], connected: true, error: null as string | null, historyError: null as string | null }
const fleet = { knights: [] as Knight[], error: null as string | null }

vi.mock('../hooks/useWebSocket', () => ({ useWebSocket: () => ws }))
vi.mock('../hooks/useFleet', () => ({ useFleet: () => fleet }))
vi.mock('../components/FleetGraph', () => ({
  FleetGraph: ({ events, knightStatuses, onKnightClick }: {
    events: unknown[]; knightStatuses: Record<string, string>; onKnightClick: (n: string) => void
  }) => (
    <div>
      <span data-testid="graph-events">{events.length}</span>
      <span data-testid="graph-statuses">{JSON.stringify(knightStatuses)}</span>
      <button onClick={() => onKnightClick('galahad')}>click galahad</button>
      <button onClick={() => onKnightClick('ghost')}>click ghost</button>
    </div>
  ),
}))
vi.mock('../components/KnightDetailDrawer', () => ({
  KnightDetailDrawer: ({ knight, onClose }: { knight: Knight | null; onClose: () => void }) =>
    knight ? <div data-testid="drawer"><span data-testid="drawer-json">{JSON.stringify(knight)}</span><button onClick={onClose}>close drawer</button></div> : null,
}))
vi.mock('../components/TaskActivityPanel', () => ({
  TaskActivityPanel: ({ taskId, hint, onClose }: { taskId: string; hint?: { knight: string }; onClose: () => void }) => (
    <div data-testid="activity"><span data-testid="activity-text">{`${taskId}|${hint ? hint.knight : 'no-hint'}`}</span><button onClick={onClose}>close activity</button></div>
  ),
}))

const kn = (name: string, domain: string, extra: Partial<Knight> = {}): Knight => ({
  name, namespace: 'ns', domain, status: 'online', ready: true, restarts: 0, age: '1h', image: 'img', labels: {}, ...extra,
})
const task = (domain: string, n: number | string, data: unknown = { task: `task ${n}` }): NatsEvent => ({
  type: 'task', subject: `fleet.tasks.${domain}.t${n}`, timestamp: `2026-11-24T10:00:${String(n).padStart(2, '0')}Z`, data,
})
const result = (n: number | string, data: unknown): NatsEvent => ({
  type: 'result', subject: `fleet.results.t${n}`, timestamp: `2026-11-24T11:00:${String(n).padStart(2, '0')}Z`, data,
})

const ui = () => <MemoryRouter><MessageFlowPage /></MemoryRouter>
const options = (label: string) => within(screen.getByLabelText(label)).getAllByRole('option').map((o) => (o as HTMLOptionElement).value)
const stat = (label: string) => screen.getByText(label).parentElement!.nextElementSibling!.textContent
const drawer = () => JSON.parse(screen.getByTestId('drawer-json').textContent!)

beforeEach(() => {
  ws.events = []; ws.connected = true; ws.error = null; ws.historyError = null
  fleet.knights = []; fleet.error = null
})

describe('knight selection', () => {
  it('opens the clicked fleet knight, not the first one', async () => {
    fleet.knights = [kn('kay', 'research'), kn('galahad', 'security', { restarts: 7 })]
    render(ui())
    await userEvent.click(screen.getByText('click galahad'))
    expect(drawer().name).toBe('galahad')
    expect(drawer().restarts).toBe(7)
  })

  it('builds a placeholder for a knight outside the fleet', async () => {
    fleet.knights = [kn('kay', 'research')]
    render(ui())
    await userEvent.click(screen.getByText('click ghost'))
    expect(drawer()).toEqual({
      name: 'ghost', domain: 'ghost', status: 'offline', ready: false, restarts: 0, age: '—', image: '', labels: {},
    })
  })

  it('picks the same namespace entry when two knights share a name, whatever the poll order', async () => {
    fleet.knights = [kn('galahad', 'security', { namespace: 'a', restarts: 1 }), kn('galahad', 'security', { namespace: 'b', restarts: 2 })]
    const { rerender } = render(ui())
    await userEvent.click(screen.getByText('click galahad'))
    expect(drawer().restarts).toBe(1)
    fleet.knights = [kn('galahad', 'security', { namespace: 'b', restarts: 2 }), kn('galahad', 'security', { namespace: 'a', restarts: 1 })]
    rerender(ui())
    expect(drawer().restarts).toBe(1)
  })

  it('swaps a placeholder for the right fleet entry among several knights', async () => {
    const { rerender } = render(ui())
    await userEvent.click(screen.getByText('click galahad'))
    expect(drawer().status).toBe('offline')
    fleet.knights = [kn('kay', 'research', { restarts: 5 }), kn('galahad', 'security', { restarts: 8 })]
    rerender(ui())
    expect(drawer().restarts).toBe(8)
  })

  it('opens a knight clicked after the fleet has loaded', async () => {
    const { rerender } = render(ui())
    fleet.knights = [kn('galahad', 'security', { restarts: 4 })]
    rerender(ui())
    await userEvent.click(screen.getByText('click galahad'))
    expect(drawer().restarts).toBe(4)
  })

  it('keeps the namespace of a knight clicked after the fleet loaded', async () => {
    const { rerender } = render(ui())
    fleet.knights = [kn('galahad', 'security', { namespace: 'a', restarts: 1 }), kn('galahad', 'security', { namespace: 'b', restarts: 2 })]
    rerender(ui())
    await userEvent.click(screen.getByText('click galahad'))
    fleet.knights = [kn('galahad', 'security', { namespace: 'b', restarts: 2 }), kn('galahad', 'security', { namespace: 'a', restarts: 1 })]
    rerender(ui())
    expect(drawer().restarts).toBe(1)
  })

  it('closes the drawer', async () => {
    render(ui())
    await userEvent.click(screen.getByText('click galahad'))
    await userEvent.click(screen.getByText('close drawer'))
    expect(screen.queryByTestId('drawer')).toBeNull()
  })

  it('hands the graph the fleet statuses and follows the poll', () => {
    fleet.knights = [kn('galahad', 'security', { status: 'online' })]
    const { rerender } = render(ui())
    expect(JSON.parse(screen.getByTestId('graph-statuses').textContent!)).toEqual({ galahad: 'online' })
    fleet.knights = [kn('galahad', 'security', { status: 'degraded' }), kn('kay', 'research', { status: 'online' })]
    rerender(ui())
    expect(JSON.parse(screen.getByTestId('graph-statuses').textContent!)).toEqual({ galahad: 'degraded', kay: 'online' })
  })
})

describe('filter options', () => {
  it('lists fleet knights and domains, skipping an empty domain, sorted', () => {
    fleet.knights = [kn('zed', 'ops'), kn('amy', 'zoo'), kn('mid', '')]
    render(ui())
    expect(options('Filter by knight')).toEqual(['', 'amy', 'mid', 'zed'])
    expect(options('Filter by domain')).toEqual(['', 'ops', 'zoo'])
  })

  it('adds the knights and domains seen in events, sorted, and follows new events', () => {
    ws.events = [task('security', 1), task('research', 2), result(3, { knight: 'Zed', success: true }), result(4, { knight: 'amy', success: true })]
    const { rerender } = render(ui())
    expect(options('Filter by knight')).toEqual(['', 'amy', 'zed'])
    expect(options('Filter by domain')).toEqual(['', 'research', 'security'])
    ws.events = [task('infra', 5), result(6, { knight: 'mid', success: true }), ...ws.events]
    rerender(ui())
    expect(options('Filter by knight')).toEqual(['', 'amy', 'mid', 'zed'])
    expect(options('Filter by domain')).toEqual(['', 'infra', 'research', 'security'])
  })

  it('resolves task domains through the fleet once it loads', async () => {
    ws.events = [task('ui', 1, { task: 'style the card' }), task('security', 2, { task: 'scan' })]
    const { rerender } = render(ui())
    fleet.knights = [kn('rt-ui', 'ui')]
    rerender(ui())
    await userEvent.selectOptions(screen.getByLabelText('Filter by knight'), 'rt-ui')
    expect(screen.queryAllByText(/^(style the card|scan)$/).map((e) => e.textContent)).toEqual(['style the card'])
  })
})

describe('domain filter', () => {
  it('uses the fleet domain of a result knight over the built-in one', async () => {
    fleet.knights = [kn('kay', 'custom')]
    ws.events = [result(1, { knight: 'kay', success: true, result: 'from kay' })]
    render(ui())
    await userEvent.selectOptions(screen.getByLabelText('Filter by domain'), 'custom')
    expect(screen.getByText('from kay')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Filter by domain'), '')
    expect(screen.getByText('from kay')).toBeInTheDocument()
  })

  it('falls back to the built-in domain for a result knight outside the fleet', async () => {
    fleet.knights = [kn('kay', 'research')]
    ws.events = [result(1, { knight: 'galahad', success: true, result: 'from galahad' }), result(2, { knight: 'kay', success: true, result: 'from kay' }), task('security', 3)]
    render(ui())
    await userEvent.selectOptions(screen.getByLabelText('Filter by domain'), 'security')
    expect(screen.getByText('from galahad')).toBeInTheDocument()
    expect(screen.queryByText('from kay')).toBeNull()
  })

  it('drops a result with no knight when a domain is chosen', async () => {
    ws.events = [result(1, { success: true, result: 'anonymous' }), task('security', 2, { task: 'scan' })]
    render(ui())
    await userEvent.selectOptions(screen.getByLabelText('Filter by domain'), 'security')
    expect(screen.queryByText('anonymous')).toBeNull()
    expect(screen.getByText('scan')).toBeInTheDocument()
  })

  it('drops a result whose knight is in another domain', async () => {
    fleet.knights = [kn('kay', 'research')]
    ws.events = [result(1, { knight: 'kay', success: true, result: 'from kay' }), task('security', 2, { task: 'scan' })]
    render(ui())
    await userEvent.selectOptions(screen.getByLabelText('Filter by domain'), 'security')
    expect(screen.queryByText('from kay')).toBeNull()
  })
})

describe('Clear button and banners', () => {
  it('appears with any single filter and not without one', async () => {
    ws.events = [task('security', 1), result(2, { knight: 'galahad', success: true })]
    render(ui())
    expect(screen.queryByText('Clear')).toBeNull()
    await userEvent.selectOptions(screen.getByLabelText('Filter by knight'), 'galahad')
    expect(screen.getByText('Clear')).toBeInTheDocument()
    await userEvent.click(screen.getByText('Clear'))
    expect(screen.queryByText('Clear')).toBeNull()
    await userEvent.selectOptions(screen.getByLabelText('Filter by type'), 'task')
    expect(screen.getByText('Clear')).toBeInTheDocument()
    await userEvent.click(screen.getByText('Clear'))
    await userEvent.selectOptions(screen.getByLabelText('Filter by domain'), 'security')
    expect(screen.getByText('Clear')).toBeInTheDocument()
  })

  it('shows no alert and no empty error text when all is well', () => {
    ws.connected = false
    render(ui())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('Disconnected').parentElement).not.toHaveTextContent('()')
  })

  it('shows the fleet error', () => {
    fleet.error = 'fleet down'
    render(ui())
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to load fleet: fleet down')
  })

  it('names a failed history load when nothing arrived', () => {
    ws.historyError = 'HTTP 500'
    render(ui())
    expect(screen.getByText('No messages loaded')).toBeInTheDocument()
  })

  it('does not show the live-feed error while connected', () => {
    ws.error = 'stale'
    render(ui())
    expect(screen.queryByText(/stale/)).toBeNull()
  })
})

describe('event list limits', () => {
  it('lists the newest 50 messages and counts them all', () => {
    ws.events = Array.from({ length: 60 }, (_, i) => task('security', i, { task: `msg-${String(i).padStart(2, '0')}` }))
    render(ui())
    expect(screen.getAllByText(/^msg-\d\d$/)).toHaveLength(50)
    expect(screen.getByText('msg-49')).toBeInTheDocument()
    expect(screen.queryByText('msg-50')).toBeNull()
    expect(screen.getByText('(60 events)')).toBeInTheDocument()
    expect(screen.getByTestId('graph-events')).toHaveTextContent('60')
  })

  it('expands and collapses a single message', async () => {
    ws.events = [task('security', 1), task('security', 2)]
    render(ui())
    await userEvent.click(screen.getByText('task 1'))
    expect(screen.getAllByText(/"task": "task/)).toHaveLength(1)
    expect(screen.getAllByRole('button', { expanded: true }).length).toBeGreaterThan(0)
    await userEvent.click(screen.getByText('task 1'))
    expect(screen.queryByText(/"task": "task/)).toBeNull()
    expect(screen.queryAllByRole('button', { expanded: true })).toHaveLength(0)
  })
})

describe('knight-to-knight communications', () => {
  const heading = '🔗 Knight-to-Knight Communications'
  const chips = () => screen.getByText(heading).nextElementSibling!.children
  beforeEach(() => { fleet.knights = [kn('galahad', 'security'), kn('kay', 'research')] })

  it('is absent without any routed message', () => {
    ws.events = [task('security', 1), task('security', 2, { task: 'x', from: 'galahad' }), task('security', 3, { task: 'x', from: 'nobody' })]
    render(ui())
    expect(screen.queryByText(heading)).toBeNull()
  })

  it('counts routes, busiest first, using knight names or domains for the sender', () => {
    ws.events = [
      task('security', 1, { task: 'a', from: 'kay' }),
      task('research', 2, { task: 'b', from: 'galahad' }),
      task('research', 3, { task: 'c', from: 'security' }),
      task('research', 4, { task: 'd', from: 'galahad' }),
    ]
    render(ui())
    const c = chips()
    expect(c).toHaveLength(2)
    expect(c[0]).toHaveTextContent('🛡️ → 📡 ×3')
    expect(c[1]).toHaveTextContent('📡 → 🛡️ ×1')
  })

  it('skips messages to oneself, from no one, or to no one', () => {
    ws.events = [
      task('research', 1, { task: 'self', from: 'kay' }),
      task('research', 2, { task: 'anon' }),
      task('unknown', 3, { task: 'nowhere', from: 'kay' }),
      task('security', 4, { task: 'ok', from: 'kay' }),
    ]
    render(ui())
    expect(chips()).toHaveLength(1)
    expect(chips()[0]).toHaveTextContent('📡 → 🛡️ ×1')
  })

  it('looks only at the newest 100 events', () => {
    ws.events = [
      ...Array.from({ length: 100 }, (_, i) => task('security', i, { task: 'x', from: 'kay' })),
      task('infra', 100, { task: 'old', from: 'kay' }),
    ]
    render(ui())
    expect(chips()).toHaveLength(1)
    expect(chips()[0]).toHaveTextContent('×100')
  })
})

describe('summary stats', () => {
  it('counts tasks, results, failures and cost from results only', () => {
    ws.events = [
      task('security', 1, { task: 'a', success: false, cost: 9 }),
      result(2, { knight: 'kay', success: true, cost: 1.5 }),
      result(3, { knight: 'kay', success: false, result: 'bad', cost: 0.5 }),
      result(5, { knight: 'kay', success: false, result: 'worse' }),
      result(4, { knight: 'kay', success: true, cost: '7' }),
      result(6, { knight: 'kay', success: true }),
    ]
    render(ui())
    expect(stat('Tasks')).toBe('1')
    expect(stat('Results')).toBe('5')
    expect(stat('Failures')).toBe('2')
    expect(stat('Cost')).toBe('$2.00')
  })
})

describe('message cards', () => {
  it('shows a task card without result details', () => {
    ws.events = [task('security', 1, { task: 'scan', success: true, cost: 2, duration_ms: 5, tool_calls: 3 })]
    render(ui())
    expect(screen.getByText('📤')).toBeInTheDocument()
    expect(screen.getByText('TASK')).toBeInTheDocument()
    expect(screen.getByText('🛡️ galahad')).toBeInTheDocument()
    expect(screen.queryByText('RESULT')).toBeNull()
    expect(screen.queryByText('OK')).toBeNull()
    expect(screen.queryByText('$2.00')).toBeNull()
    expect(screen.queryByText('5ms')).toBeNull()
    expect(screen.queryByText('🔧3')).toBeNull()
  })

  it('shows a result card with outcome, cost, duration and tool calls', () => {
    ws.events = [result(1, { knight: 'galahad', success: true, result: 'done', cost: 0, duration_ms: 2500, tool_calls: 0 })]
    render(ui())
    const card = within(screen.getByText('RESULT').closest('button')!)
    expect(card.getByText('📥')).toBeInTheDocument()
    expect(card.getByText('OK')).toBeInTheDocument()
    expect(card.getByText('$0.0000')).toBeInTheDocument()
    expect(card.getByText('2.5s')).toBeInTheDocument()
    expect(card.getByText('🔧0')).toBeInTheDocument()
  })

  it('shows FAIL for a failed result', () => {
    ws.events = [result(1, { knight: 'galahad', success: false, result: 'x' })]
    render(ui())
    expect(screen.getByText('FAIL')).toBeInTheDocument()
  })

  it('omits outcome, cost, duration and tool calls the payload lacks or mistypes', () => {
    ws.events = [result(1, { result: 'plain', cost: '1', duration_ms: '5', tool_calls: '2' })]
    render(ui())
    const card = within(screen.getByText('RESULT').closest('button')!)
    expect(card.queryByText('OK')).toBeNull()
    expect(card.queryByText('FAIL')).toBeNull()
    expect(card.queryByText(/\$/)).toBeNull()
    expect(card.queryByText(/ms$/)).toBeNull()
    expect(card.queryByText(/🔧/)).toBeNull()
    expect(card.queryByText(/galahad|kay/)).toBeNull()
    expect(card.queryByText('—')).toBeNull()
  })
})

describe('task activity', () => {
  it('opens the activity panel for the card knight and closes it', async () => {
    ws.events = [task('security', 1)]
    render(ui())
    expect(screen.queryByTestId('activity')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Task activity t1' }))
    expect(screen.getByTestId('activity-text')).toHaveTextContent('t1|galahad')
    await userEvent.click(screen.getByText('close activity'))
    expect(screen.queryByTestId('activity')).toBeNull()
  })

  it('passes no hint for a card with no knight', async () => {
    ws.events = [{ type: 'task', subject: 'fleet.tasks..t9', timestamp: '2026-11-24T10:00:00Z', data: { task: 'orphan' } }]
    render(ui())
    await userEvent.click(screen.getByRole('button', { name: 'Task activity t9' }))
    expect(screen.getByTestId('activity-text')).toHaveTextContent('t9|no-hint')
  })

  it('has no activity button on a card without a task id', () => {
    ws.events = [{ type: 'task', subject: 'fleet.tasks.security', timestamp: '2026-11-24T10:00:00Z', data: { task: 'no id' } }]
    render(ui())
    expect(screen.queryByRole('button', { name: /Task activity/ })).toBeNull()
  })
})

describe('keyboard on the message text', () => {
  it('toggles with Enter and Space, not with other keys', async () => {
    ws.events = [task('security', 1)]
    render(ui())
    const text = screen.getByText('task 1').parentElement!
    text.focus()
    await userEvent.keyboard('a')
    expect(screen.queryByText(/"task": "task/)).toBeNull()
    await userEvent.keyboard('{Enter}')
    expect(screen.getAllByText(/"task": "task/)).toHaveLength(1)
    await userEvent.keyboard(' ')
    expect(screen.queryByText(/"task": "task/)).toBeNull()
  })

  it('prevents the default action for Enter and Space only', () => {
    ws.events = [task('security', 1)]
    render(ui())
    const text = screen.getByText('task 1').parentElement!
    expect(fireEvent.keyDown(text, { key: 'Enter' })).toBe(false)
    expect(fireEvent.keyDown(text, { key: ' ' })).toBe(false)
    expect(fireEvent.keyDown(text, { key: 'a' })).toBe(true)
  })
})

describe('task card details', () => {
  it('shows no result details on a task card even if the payload has them', () => {
    ws.events = [task('security', 1, { task: 'x', success: true, cost: 1.5, duration_ms: 1200, tool_calls: 3 })]
    render(ui())
    const card = within(screen.getByText('TASK').closest('button')!)
    expect(card.queryByText('OK')).toBeNull()
    expect(card.queryByText(/\$/)).toBeNull()
    expect(card.queryByText(/🔧/)).toBeNull()
    expect(card.queryByText(/\d(ms|s)$/)).toBeNull()
  })
})
