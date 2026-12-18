import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { FleetPage } from './Fleet'
import type { Knight } from '../hooks/useFleet'
import { cardKey, type CardMap } from '../lib/cards'
import { galahadCard } from '../test/fixtures/cards'
import { notEnforced } from '../test/fixtures/isolation'
import { statValue } from '../test/stat'
import type { KnightLoadMap } from '../hooks/useKnightLoad'

const k = (name: string, domain = 'x'): Knight => ({
  name, domain, status: 'online', ready: true, restarts: 0, age: '1h', image: 'knight:latest', labels: {},
})

let knights: Knight[] = []
let fleetError: string | null = null
let fleetLoading = false
vi.mock('../hooks/useFleet', () => ({
  useFleet: () => ({ knights, loading: fleetLoading, error: fleetError, refresh: vi.fn() }),
}))
let wsEvents: unknown[] = []
vi.mock('../hooks/useWebSocket', () => ({ useWebSocket: () => ({ events: wsEvents }) }))
let loads: KnightLoadMap = new Map()
vi.mock('../hooks/useKnightLoad', async (orig) => ({
  ...(await orig<typeof import('../hooks/useKnightLoad')>()),
  useKnightLoad: () => loads,
}))
let cards: CardMap = new Map()
vi.mock('../hooks/useCards', () => ({ useCards: () => ({ cards, loading: false, unavailable: false }) }))
const usageCalls: unknown[][] = []
vi.mock('../hooks/useUsage', () => ({
  useUsage: (...args: unknown[]) => { usageCalls.push(args); return { data: null, loading: false, error: null, unavailable: false } },
}))
vi.mock('../components/KnightDetailDrawer', () => ({
  KnightDetailDrawer: ({ knight, onClose }: { knight: Knight | null; onClose: () => void }) =>
    knight ? <div data-testid="drawer">{knight.name}<button onClick={onClose}>close</button></div> : null,
}))
vi.mock('./Queues', () => ({ QueuesPage: () => <h2>Queues stub</h2> }))

const Where = () => <div data-testid="where">{useLocation().search}</div>
const Go = ({ to }: { to: string }) => { const nav = useNavigate(); return <button onClick={() => nav(to)}>go {to}</button> }
const names = () => screen.queryAllByRole('heading', { level: 3 }).map((h) => h.textContent)
const result = (extra: Record<string, unknown>, i = 0) => ({
  type: 'result', subject: `a.results.t${i}`, timestamp: `2026-11-24T10:0${i}:00Z`, data: extra,
})
const ui = (entry = '/fleet', extra?: React.ReactNode) => <MemoryRouter initialEntries={[entry]}><FleetPage />{extra}<Where /></MemoryRouter>

beforeEach(() => {
  knights = [k('galahad', 'security'), k('patsy', 'vault'), k('kay', 'research')]
  fleetError = null
  fleetLoading = false
  wsEvents = []
  loads = new Map()
  cards = new Map()
  usageCalls.length = 0
})

describe('Fleet placeholders and summary', () => {
  it('shows … while loading with no knights, — after an error, and numbers otherwise', () => {
    knights = []
    fleetLoading = true
    const { unmount } = render(ui())
    expect(statValue('Online')).toBe('…')
    expect(statValue('Restarts')).toBe('…')
    unmount()
    fleetLoading = false
    fleetError = 'boom'
    const second = render(ui())
    expect(statValue('Online')).toBe('—')
    second.unmount()
    fleetError = null
    render(ui())
    expect(statValue('Online')).toBe('0/0')
    expect(statValue('Restarts')).toBe('0')
  })

  it('shows numbers while loading when there are knights', () => {
    fleetLoading = true
    render(ui())
    expect(statValue('Online')).toBe('3/3')
    expect(screen.getByText('Summoning knights to the table...')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Knights' })).toBeNull()
  })

  it('hides the spinner text and shows the Knights heading when not loading', () => {
    render(ui())
    expect(screen.queryByText('Summoning knights to the table...')).toBeNull()
    expect(screen.getByRole('heading', { level: 2, name: 'Knights' })).toBeInTheDocument()
  })

  it('shows the seated subtitle, the restart total, the domain count and zero cost', () => {
    knights = [
      { ...k('a', 'd1'), restarts: 2, status: 'offline' },
      { ...k('b', 'd1'), restarts: 3 },
      { ...k('c', 'd2') },
    ]
    render(ui())
    expect(screen.getByText('2/3 knights seated • observing the realm')).toBeInTheDocument()
    expect(statValue('Restarts')).toBe('5')
    expect(statValue('Domains')).toBe('2')
    expect(statValue('Offline')).toBe('1/3')
    expect(statValue('Session Cost')).toBe('$0.00')
    expect(statValue('Tasks')).toBe('0')
  })
})

describe('Fleet cost figures', () => {
  it('sums positive costs, counts them as tasks and ignores everything else', () => {
    wsEvents = [
      result({ knight: 'galahad', cost: 1.5, success: true }, 1),
      result({ cost: 2, success: true }, 2),
      result({ knight: 'kay', cost: 0, success: true }, 3),
      result({ knight: 'kay', cost: -5, success: true }, 4),
      result({ knight: 'kay', cost: '9', success: true }, 5),
      { type: 'task', subject: 'a.tasks.x', timestamp: '2026-11-24T10:06:00Z', data: { knight: 'kay', cost: 7 } },
    ]
    render(ui())
    expect(statValue('Session Cost')).toBe('$3.50')
    expect(statValue('Tasks')).toBe('2')
  })

  it('updates the figures when new events arrive', () => {
    const { rerender } = render(ui())
    expect(statValue('Tasks')).toBe('0')
    wsEvents = [result({ knight: 'galahad', cost: 1, success: true })]
    rerender(ui())
    expect(statValue('Tasks')).toBe('1')
  })

  it('follows a change of the selected table', () => {
    wsEvents = [
      { ...result({ knight: 'galahad', cost: 1, success: true }, 1), table: 'a' },
      { ...result({ knight: 'kay', cost: 4, success: true }, 2), table: 'b' },
    ]
    render(ui('/fleet?table=a', <Go to="/fleet?table=b" />))
    expect(statValue('Session Cost')).toBe('$1.00')
    fireEvent.click(screen.getByText('go /fleet?table=b'))
    expect(statValue('Session Cost')).toBe('$4.00')
  })
})

describe('Fleet recent failures', () => {
  it('lists only failed results, with the knight emoji and name', () => {
    wsEvents = [
      result({ knight: 'galahad', success: false, result: 'disk full' }, 1),
      result({ knight: 'galahad', success: true }, 2),
      result({ knight: 'galahad' }, 3),
      { type: 'task', subject: 'a.tasks.x', timestamp: '2026-11-24T10:04:00Z', data: { knight: 'galahad', success: false } },
      result({ knight: 'unlisted-knight', success: false, result: 'oops' }, 5),
      result({ success: false, result: 'nameless' }, 6),
    ]
    render(ui())
    expect(screen.getByText('⚠️ Recent Failures (3)')).toBeInTheDocument()
    expect(screen.getByText('disk full')).toBeInTheDocument()
    expect(screen.getByText('unlisted-knight')).toBeInTheDocument()
    expect(screen.getByText('unknown')).toBeInTheDocument()
    expect(screen.getAllByText('🤖')).toHaveLength(2)
  })

  it('shows no failures section without failed results', () => {
    wsEvents = [result({ knight: 'galahad', success: true })]
    render(ui())
    expect(screen.queryByText(/Recent Failures/)).toBeNull()
  })
})

describe('Fleet filters from the URL', () => {
  it('starts with empty filters and the name sort', () => {
    loads = new Map([['/galahad', { pending: 0, inFlight: 0 }]])
    render(ui())
    expect(screen.getByLabelText('Filter by name')).toHaveValue('')
    expect(screen.getByLabelText('Filter by status')).toHaveValue('')
    expect(screen.getByLabelText('Filter by load')).toHaveValue('')
    expect(screen.getByLabelText('Sort by')).toHaveValue('name')
    expect(screen.getByRole('option', { name: 'Sort: Name' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Sort: Restarts' })).toBeInTheDocument()
    expect(names()).toEqual(['galahad', 'kay', 'patsy'])
    expect(screen.queryByTestId('drawer')).toBeNull()
  })

  it('reads an unknown sort or load as the default', () => {
    loads = new Map([['/galahad', { pending: 1, inFlight: 0 }]])
    render(ui('/fleet?sort=bogus&load=bogus'))
    expect(screen.getByLabelText('Sort by')).toHaveValue('name')
    expect(screen.getByLabelText('Filter by load')).toHaveValue('')
    expect(names()).toEqual(['galahad', 'kay', 'patsy'])
  })

  it('trims the name filter', () => {
    render(ui('/fleet?q=%20%20pat%20%20'))
    expect(names()).toEqual(['patsy'])
  })

  it('sorts by restarts, most first, ties by name', async () => {
    knights = [{ ...k('b'), restarts: 1 }, { ...k('a'), restarts: 1 }, { ...k('c'), restarts: 5 }, { ...k('d'), restarts: 0 }]
    render(ui())
    await userEvent.setup().selectOptions(screen.getByLabelText('Sort by'), 'restarts')
    expect(names()).toEqual(['c', 'a', 'b', 'd'])
    expect(screen.getByTestId('where').textContent).toBe('?sort=restarts')
  })

  it('sorts by status with an unknown status last and ties by name', () => {
    const mk = (order: string[]) => order.map((n) => (n === 'zz' ? { ...k('a'), status: 'weird' } : n === 'off' ? { ...k('b'), status: 'offline' } : { ...k('c'), status: 'busy' }))
    for (const order of [['zz', 'off', 'bus'], ['off', 'zz', 'bus'], ['bus', 'off', 'zz'], ['bus', 'zz', 'off']]) {
      knights = mk(order)
      const { unmount } = render(ui('/fleet?sort=status'))
      expect(names()).toEqual(['c', 'b', 'a'])
      unmount()
    }
    knights = [{ ...k('z'), status: 'online' }, { ...k('y'), status: 'online' }]
    render(ui('/fleet?sort=status'))
    expect(names()).toEqual(['y', 'z'])
  })

  it('sorts by name, not status, unless asked', () => {
    knights = [{ ...k('a'), status: 'offline' }, { ...k('b'), status: 'online' }, { ...k('c'), status: 'busy' }]
    render(ui())
    expect(names()).toEqual(['a', 'b', 'c'])
  })

  it('sorts by name, not status, unless asked', () => {
    knights = [{ ...k('a'), status: 'offline' }, { ...k('b'), status: 'online' }, { ...k('c'), status: 'busy' }]
    render(ui())
    expect(names()).toEqual(['a', 'b', 'c'])
  })

  it('sorts by restarts regardless of status', () => {
    knights = [{ ...k('a'), status: 'offline', restarts: 9 }, { ...k('b'), status: 'online', restarts: 1 }, { ...k('c'), status: 'busy', restarts: 5 }]
    render(ui('/fleet?sort=restarts'))
    expect(names()).toEqual(['a', 'c', 'b'])
  })

  it('does not sort by restarts unless asked', () => {
    knights = [{ ...k('b'), restarts: 1 }, { ...k('a'), restarts: 0 }, { ...k('c'), restarts: 5 }]
    render(ui())
    expect(names()).toEqual(['a', 'b', 'c'])
  })

  it('writes the sort to the URL', () => {
    render(ui())
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'status' } })
    expect(screen.getByTestId('where').textContent).toBe('?sort=status')
  })
})

describe('Fleet load filter', () => {
  it('counts pending or running work as busy', () => {
    knights = [k('a'), k('b'), k('c'), k('d')]
    loads = new Map([
      ['/a', { pending: 1, inFlight: 1 }], ['/b', { pending: 0, inFlight: 1 }],
      ['/c', { pending: 1, inFlight: 0 }], ['/d', { pending: 0, inFlight: 0 }],
    ])
    render(ui('/fleet?load=busy'))
    expect(names()).toEqual(['a', 'b', 'c'])
  })
})

describe('Fleet empty filter results', () => {
  it('says no knight matches when the name filter excludes everyone', () => {
    render(ui('/fleet?q=zzz'))
    expect(screen.getByText('No knight matches these filters.')).toBeInTheDocument()
  })
  it('says so for the status filter', () => {
    render(ui('/fleet?status=offline'))
    expect(screen.getByText('No knight matches these filters.')).toBeInTheDocument()
  })
  it('says so for the load filter', () => {
    loads = new Map([['/galahad', { pending: 0, inFlight: 0 }]])
    render(ui('/fleet?load=busy'))
    expect(screen.getByText('No knight matches these filters.')).toBeInTheDocument()
  })
  it('says so for the not isolated filter', async () => {
    knights = [{ ...k('a'), isolation: { state: 'isolated', hostnameRulesEnforced: true } as Knight['isolation'] }]
    render(ui())
    expect(screen.queryByText('No knight matches these filters.')).toBeNull()
    await userEvent.setup().click(screen.getByRole('button', { name: /not isolated \(0\)/i }))
    expect(screen.getByText('No knight matches these filters.')).toBeInTheDocument()
  })
  it('shows nothing when no filter excludes anyone, while loading, or with an empty fleet', () => {
    const { unmount } = render(ui())
    expect(screen.queryByText(/No knight (matches|has)/)).toBeNull()
    unmount()
    fleetLoading = true
    const second = render(ui('/fleet?q=zzz'))
    expect(screen.queryByText(/No knight (matches|has)/)).toBeNull()
    second.unmount()
    fleetLoading = false
    knights = []
    render(ui('/fleet?q=zzz'))
    expect(screen.queryByText(/No knight (matches|has)/)).toBeNull()
  })
})

describe('Fleet paging', () => {
  it('offers more only above the page size', () => {
    knights = Array.from({ length: 60 }, (_, i) => k(`k${String(i).padStart(2, '0')}`))
    const { unmount } = render(ui())
    expect(screen.queryByText(/Show 60 more/)).toBeNull()
    unmount()
    knights = [...knights, k('k60')]
    render(ui())
    expect(screen.getByText('Show 60 more (1 left)')).toBeInTheDocument()
  })
})

describe('Fleet isolation button', () => {
  it('shows the count of knights that are not isolated', () => {
    knights = [{ ...k('a'), isolation: notEnforced }, k('b')]
    render(ui())
    expect(screen.getByRole('button', { name: /not isolated \(1\)/i })).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('Fleet usage window', () => {
  it('asks for seven days of usage per knight and status, narrowed to the table', () => {
    render(ui('/fleet?table=personal'))
    const [win, opts] = usageCalls[usageCalls.length - 1] as [{ days: number[]; end: number }, { table?: string; groupBy?: string[] }]
    expect(win.days).toHaveLength(7)
    expect(win.end).toBeGreaterThan(win.days[6])
    expect(opts).toEqual({ table: 'personal', groupBy: ['knight', 'status'] })
  })
  it('sends no table when none is selected', () => {
    render(ui('/fleet'))
    const [, opts] = usageCalls[usageCalls.length - 1] as [unknown, { table?: string; groupBy?: string[] }]
    expect(opts.table).toBeUndefined()
    expect(opts.groupBy).toEqual(['knight', 'status'])
  })
})

describe('Fleet cards by table', () => {
  const card = (table: string, tag: string) => ({
    ...galahadCard, table,
    card: { ...galahadCard.card, skills: [{ id: tag, name: tag, tags: [tag] }] },
  })
  it('uses the first card when the knight table is "none"', async () => {
    const user = userEvent.setup()
    knights = [{ ...k('galahad'), table: 'none' }]
    cards = new Map([[cardKey('work', 'galahad'), card('work', 'first')], [cardKey('none', 'galahad'), card('none', 'second')]])
    render(ui())
    await user.click(screen.getByRole('button', { name: 'first' }))
    expect(names()).toEqual(['galahad'])
    await user.click(screen.getByRole('button', { name: 'first' }))
    await user.click(screen.getByRole('button', { name: 'second' }))
    expect(names()).toEqual([])
  })

  it('follows a change of the cards', () => {
    cards = new Map([[cardKey('personal', 'galahad'), galahadCard]])
    const { rerender } = render(ui())
    expect(screen.queryByRole('button', { name: 'ops-new' })).toBeNull()
    cards = new Map([[cardKey('personal', 'galahad'), card('personal', 'ops-new')]])
    rerender(ui())
    expect(screen.getByRole('button', { name: 'ops-new' })).toBeInTheDocument()
  })
})

describe('Fleet drawer selection', () => {
  it('does not reopen a closed drawer when the knight comes back', async () => {
    const user = userEvent.setup()
    const { rerender } = render(ui())
    await user.click(screen.getByRole('heading', { level: 3, name: 'galahad' }))
    expect(screen.getByTestId('drawer')).toBeInTheDocument()
    const all = knights
    knights = all.filter((x) => x.name !== 'galahad')
    rerender(ui())
    expect(screen.queryByTestId('drawer')).toBeNull()
    knights = all
    rerender(ui())
    expect(screen.queryByTestId('drawer')).toBeNull()
  })

  it('keeps the selection while the fleet reloads', async () => {
    const user = userEvent.setup()
    const { rerender } = render(ui())
    await user.click(screen.getByRole('heading', { level: 3, name: 'galahad' }))
    const all = knights
    knights = []
    fleetLoading = true
    rerender(ui())
    knights = all
    fleetLoading = false
    rerender(ui())
    expect(screen.getByTestId('drawer')).toHaveTextContent('galahad')
  })

  it('closing the drawer of a clicked card leaves the URL alone', async () => {
    const user = userEvent.setup()
    render(ui())
    await user.click(screen.getByRole('heading', { level: 3, name: 'galahad' }))
    await user.click(screen.getByText('close'))
    expect(screen.queryByTestId('drawer')).toBeNull()
    expect(screen.getByTestId('where').textContent).toBe('')
  })

  it('reopens the same ?knight= once the parameter was cleared and set again', () => {
    render(ui('/fleet?knight=kay', <><Go to="/fleet" /><Go to="/fleet?knight=kay" /></>))
    fireEvent.click(screen.getByText('close'))
    expect(screen.queryByTestId('drawer')).toBeNull()
    fireEvent.click(screen.getByText('go /fleet?knight=kay'))
    expect(screen.getByTestId('drawer')).toHaveTextContent('kay')
  })

  it('does not open the knight of another table', () => {
    knights = [{ ...k('galahad'), table: 'personal' }, { ...k('rt-ui'), table: 'dev' }]
    render(ui('/fleet?table=personal&knight=rt-ui'))
    expect(screen.queryByTestId('drawer')).toBeNull()
  })

  it('opens the knight of the selected table', () => {
    knights = [{ ...k('galahad'), table: 'personal' }, { ...k('rt-ui'), table: 'dev' }]
    render(ui('/fleet?table=dev&knight=rt-ui'))
    expect(screen.getByTestId('drawer')).toHaveTextContent('rt-ui')
  })
})

describe('Fleet activity follows events and domains', () => {
  const taskEvent = () => ({ type: 'task', subject: 'fleet.tasks.ui.t1', data: {}, timestamp: new Date().toISOString(), live: true })
  it('shows Working when a task event arrives later', () => {
    knights = [k('rt-ui', 'ui'), k('kay', 'research')]
    const { rerender } = render(ui())
    expect(screen.queryByText('Working...')).toBeNull()
    wsEvents = [taskEvent()]
    rerender(ui())
    expect(screen.getAllByText('Working...')).toHaveLength(1)
  })
  it('re-attributes when the domain owner changes', () => {
    knights = [k('rt-ui', 'ui'), k('kay', 'research')]
    wsEvents = [taskEvent()]
    const { rerender } = render(ui())
    expect(screen.getAllByText('Working...')).toHaveLength(1)
    knights = [k('rt-ui', 'ui'), k('rt-ui-2', 'ui')]
    rerender(ui())
    expect(screen.queryByText('Working...')).toBeNull()
  })
})
