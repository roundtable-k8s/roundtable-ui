import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BrowserRouter } from 'react-router-dom'
import { DashboardPage, SESSION_COST_REFRESH_MS } from './Dashboard'
import { useFleet } from '../hooks/useFleet'
import { apiGet, apiGetWithTotal, ApiError } from '../lib/api'
import { useWebSocket } from '../hooks/useWebSocket'
import { statValue } from '../test/stat'
import { getKnightConfig } from '../lib/knights'

// Mock the hooks
vi.mock('../hooks/useFleet', () => ({
  useFleet: vi.fn(() => ({
    knights: [
      {
        name: 'galahad',
        domain: 'security',
        status: 'online',
        ready: true,
        restarts: 0,
        age: '2h',
        image: 'knight:latest',
       
        labels: {},
        phase: 'Ready',
      },
      {
        name: 'lancelot',
        domain: 'frontend',
        status: 'online',
        ready: true,
        restarts: 0,
        age: '1h',
        image: 'knight:latest',
       
        labels: {},
        phase: 'Ready',
      },
    ],
    loading: false,
    error: null,
  })),
}))

vi.mock('../hooks/useWebSocket', () => ({
  eventKey: (e: { subject: string; timestamp: string }) => `${e.subject}:${e.timestamp}`,
  useWebSocket: vi.fn(() => ({
    events: [],
    connected: true,
  })),
}))

const runningState = vi.hoisted(() => ({
  current: { tasks: new Map(), loading: false, error: null as string | null, unavailable: false },
}))
vi.mock('../hooks/useRunning', () => ({ useRunning: () => runningState.current }))

vi.mock('../lib/api', () => ({
  apiGet: vi.fn((url: string) => {
    if (url === '/api/chains?limit=500') {
      return Promise.resolve([
        {
          name: 'test-chain',
          phase: 'Running',
          startTime: new Date().toISOString(),
          steps: [],
        },
      ])
    }
    if (url === '/api/fleet') {
      return Promise.resolve([
        { name: 'galahad' },
        { name: 'lancelot' },
      ])
    }
    return Promise.resolve({})
  }),
  apiGetWithTotal: vi.fn(async (url: string, init?: unknown) => {
    const { apiGet } = await import('../lib/api')
    return { items: await apiGet(url, init as never), total: null }
  }),
  // session introspection goes through apiGet — the default {} answer is
  // an empty reply, so cost fan-out resolves without network access
  ApiError: class ApiError extends Error {
    constructor(public status: number, message: string) { super(message) }
  },
}))

function renderDashboard(url?: string) {
  if (url) window.history.replaceState(null, '', url)
  return render(
    <BrowserRouter>
      <DashboardPage />
    </BrowserRouter>
  )
}

// Tests override these mocks; put the defaults back after every test, pass or fail.
let defaults: { apiGetWithTotal: unknown; apiGet: unknown; useFleet: unknown; useWebSocket: unknown }
beforeEach(() => {
  defaults = {
    apiGetWithTotal: vi.mocked(apiGetWithTotal).getMockImplementation(),
    apiGet: vi.mocked(apiGet).getMockImplementation(),
    useFleet: vi.mocked(useFleet).getMockImplementation(),
    useWebSocket: vi.mocked(useWebSocket).getMockImplementation(),
  }
})
afterEach(() => {
  window.history.replaceState(null, '', '/')
  vi.mocked(apiGet).mockReset().mockImplementation(defaults.apiGet as typeof apiGet)
  vi.mocked(apiGetWithTotal).mockReset().mockImplementation(defaults.apiGetWithTotal as typeof apiGetWithTotal)
  vi.mocked(useFleet).mockReset().mockImplementation(defaults.useFleet as typeof useFleet)
  vi.mocked(useWebSocket).mockReset().mockImplementation(defaults.useWebSocket as typeof useWebSocket)
})

describe('DashboardPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows online knight count', async () => {
    renderDashboard()
    await waitFor(() => {
      expect(screen.getByText('2/2')).toBeInTheDocument() // 2 of 2 knights online
    })
  })

  it('cost panel is collapsed by default', () => {
    window.history.replaceState(null, '', '/')
    renderDashboard()
    // Panel should be collapsed, so detailed breakdown not visible initially
    const costPanel = screen.queryByText(/Per-Knight Breakdown/i)
    // If collapsed, this may not be in the document
    expect(costPanel).not.toBeInTheDocument()
  })

  it('cost panel is expanded when the URL has costs=1', async () => {
    renderDashboard('/?costs=1')
    await waitFor(() => {
      expect(screen.getByText(/Daily Cost Trend/i)).toBeInTheDocument()
    })
  })

  it('shows the usage trends inside the open cost panel and keeps costs=1 in the URL', async () => {
    renderDashboard('/?costs=1&x=1')
    await waitFor(() => expect(screen.getByRole('button', { name: /Cost Details/i })).toHaveAttribute('aria-expanded', 'true'))
    expect(window.location.search).toBe('?costs=1&x=1')
    await userEvent.setup().click(screen.getByRole('button', { name: /Cost Details/i }))
    expect(window.location.search).toBe('?x=1')
  })

  it('opens the cost panel into the URL and removes the param on close', async () => {
    const user = userEvent.setup()
    renderDashboard('/')
    await user.click(screen.getByRole('button', { name: /Cost Details/i }))
    expect(window.location.search).toBe('?costs=1')
    await user.click(screen.getByRole('button', { name: /Cost Details/i }))
    expect(window.location.search).toBe('')
  })

  it('treats an unknown costs value as closed', () => {
    renderDashboard('/?costs=2')
    expect(screen.getByRole('button', { name: /Cost Details/i })).toHaveAttribute('aria-expanded', 'false')
  })

  it('toggles cost panel when clicked', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/')
    renderDashboard()

    // Find and click the cost panel toggle button
    const costButton = screen.getByRole('button', { name: /Cost Details/i })

    // Initially collapsed
    expect(screen.queryByText(/Daily Cost Trend/i)).not.toBeInTheDocument()

    // Click to expand
    await user.click(costButton)

    await waitFor(() => {
      expect(screen.getByText(/Daily Cost Trend/i)).toBeInTheDocument()
    })

    // Click to collapse
    await user.click(costButton)

    await waitFor(() => {
      expect(screen.queryByText(/Daily Cost Trend/i)).not.toBeInTheDocument()
    })
  })

  it('shows the connection state in the header', () => {
    renderDashboard()
    expect(screen.getByText(/Fleet status at a glance/)).toHaveTextContent('🟢 Live')
    vi.mocked(useWebSocket).mockReturnValue({ events: [], connected: false } as unknown as ReturnType<typeof useWebSocket>)
    renderDashboard()
    expect(screen.getAllByText(/Fleet status at a glance/).at(-1)).toHaveTextContent('🔴 Disconnected')
  })

  it('renders fleet link', () => {
    renderDashboard()
    const links = screen.getAllByRole('link', { name: /View all/i })
    expect(links.some(l => l.getAttribute('href') === '/fleet')).toBe(true)
  })

  it('shows the running-task count linking to the Running page', () => {
    const t = (taskId: string, status: string) => [taskId, { taskId, knight: 'galahad', status, startedAt: '' }] as const
    runningState.current = { ...runningState.current, tasks: new Map([t('a', 'running'), t('b', 'running'), t('c', 'stale'), t('d', 'lost')]) }
    renderDashboard()
    const card = screen.getByRole('link', { name: 'Running tasks' })
    expect(card).toHaveAttribute('href', '/live')
    expect(card).toHaveTextContent('Running Tasks4')
    expect(card).toHaveTextContent('1 stale • 1 lost')
    runningState.current = { ...runningState.current, tasks: new Map() }
  })

  it('renders chains link', () => {
    renderDashboard()
    const links = screen.getAllByRole('link', { name: /View all/i })
    expect(links.some(l => l.getAttribute('href') === '/chains')).toBe(true)
  })

  it('handles empty fleet gracefully', () => {
    vi.mocked(useFleet).mockReturnValueOnce({
      knights: [],
      loading: false,
      error: null,
    } as unknown as ReturnType<typeof useFleet>)

    renderDashboard()
    expect(screen.getByText('Command Center')).toBeInTheDocument()
  })

  const fleetOf = (names: string[]) => ({
    knights: names.map(name => ({
      name, domain: 'x', status: 'online', ready: true, restarts: 0, age: '1h',
      image: '', labels: {}, phase: 'Ready',
    })),
    loading: false,
    error: null,
  }) as unknown as ReturnType<typeof useFleet>

  it('lists fleet knights that are not in KNIGHT_CONFIG', () => {
    vi.mocked(useFleet).mockImplementation(() => fleetOf(['rt-lead', 'merlin']))
    renderDashboard()
    expect(screen.getByText('merlin')).toBeInTheDocument()
    expect(screen.getByText('rt-lead')).toBeInTheDocument()
    expect(screen.getAllByText('online').length).toBe(2)
    expect(screen.queryByText('galahad')).not.toBeInTheDocument()
  })

  it('shows an empty state, not offline tiles, for an empty fleet', () => {
    vi.mocked(useFleet).mockImplementation(() => fleetOf([]))
    renderDashboard()
    expect(screen.getByRole('heading', { name: 'No knights yet' })).toBeInTheDocument()
    expect(screen.queryByText('offline')).not.toBeInTheDocument()
    expect(screen.queryByText('galahad')).not.toBeInTheDocument()
  })

  it('puts the date-range selector on the chain cost table only', async () => {
    renderDashboard('/?costs=1')
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Last 7 days' })).toBeInTheDocument()
    })
  })

  it('labels event-derived cost figures by the buffer span, never as days (#661)', async () => {
    const ts = new Date(Date.now() - 2 * 3600_000).toISOString()
    const events = [{
      type: 'result' as const, subject: 'fleet.results.t-1', timestamp: ts, live: true,
      data: { knight: 'galahad', cost: 0.5, success: true, task_id: 't-1' },
    }]
    vi.mocked(useWebSocket).mockReturnValue({ events, connected: true } as unknown as ReturnType<typeof useWebSocket>)
    renderDashboard('/?costs=1')
    const toggle = screen.getByRole('button', { name: /Cost Details/i })
    expect(toggle).toHaveTextContent(/last 1 events, since/)
    expect(toggle).not.toHaveTextContent(/days?\b|24h/i)
    expect(screen.getByTestId('cost-coverage')).toHaveTextContent(/last 1 events, since/)
    expect(screen.getByTestId('cost-coverage')).not.toHaveTextContent(/days/)
  })
})

describe('DashboardPage session cost refresh (#152)', () => {
  const result = (knight: string, ts: string, cost: number) => ({
    type: 'result' as const,
    subject: `fleet.results.t-${ts}`,
    timestamp: ts,
    live: true,
    data: { knight, cost, success: true, task_id: `t-${ts}` },
  })

  async function setup(events: unknown[], sessionCost: () => number) {
    vi.mocked(apiGet).mockImplementation(((url: string, init?: unknown) => {
      const m = /fleet\/(\w+)\/session/.exec(url)
      if (!m) return (defaults.apiGet as (u: string, i?: unknown) => Promise<unknown>)(url, init)
      // Only galahad has session stats
      if (m[1] === 'galahad') return Promise.resolve({ session: { cost: sessionCost() } })
      return Promise.reject(new ApiError(404, 'no introspection'))
    }) as unknown as typeof apiGet)
    const ws = vi.mocked(useWebSocket)
    ws.mockReturnValue({ events: [], connected: true } as unknown as ReturnType<typeof useWebSocket>)
    const view = renderDashboard()
    await waitFor(() => expect(screen.getAllByText('$1.00').length).toBeGreaterThan(0))
    ws.mockReturnValue({ events, connected: true } as unknown as ReturnType<typeof useWebSocket>)
    return { view }
  }

  it('refreshes (debounced) session cost for a knight with session stats, without double-counting', async () => {
    let cost = 1
    const evs = [result('galahad', '2026-01-01T00:00:02Z', 0.5), result('galahad', '2026-01-01T00:00:01Z', 0.5)]
    const { view } = await setup(evs, () => cost)
    const before = vi.mocked(apiGet).mock.calls.filter(c => /\/session\?/.test(String(c[0]))).length
    cost = 2
    view.rerender(<BrowserRouter><DashboardPage /></BrowserRouter>)
    await waitFor(() => expect(screen.getAllByText('$2.00').length).toBeGreaterThan(0), { timeout: 4000 })
    // Two results in a burst => a single coalesced fetch; live costs not added on top
    expect(vi.mocked(apiGet).mock.calls.filter(c => /\/session\?/.test(String(c[0]))).length - before).toBe(1)
    expect(screen.queryByText('$3.00')).not.toBeInTheDocument()
  })

  it('backfills live cost for a knight without session stats and does not fetch', async () => {
    const { view } = await setup([], () => 1)
    const before = vi.mocked(apiGet).mock.calls.filter(c => /\/session\?/.test(String(c[0]))).length
    vi.mocked(useWebSocket).mockReturnValue({
      events: [result('lancelot', '2026-01-01T00:00:03Z', 0.25)], connected: true,
    } as unknown as ReturnType<typeof useWebSocket>)
    view.rerender(<BrowserRouter><DashboardPage /></BrowserRouter>)
    await waitFor(() => expect(screen.getAllByText('$1.25').length).toBeGreaterThan(0))
    await new Promise(r => setTimeout(r, 2300))
    expect(vi.mocked(apiGet).mock.calls.filter(c => /\/session\?/.test(String(c[0]))).length).toBe(before)
  })
})

describe('DashboardPage session cost follows the fleet (#645)', () => {
  const fleet = (names: string[]) => ({
    knights: names.map(name => ({
      name, domain: 'x', status: 'online', ready: true, restarts: 0, age: '1h',
      image: '', labels: {}, phase: 'Ready',
    })),
    loading: false,
    error: null,
  }) as unknown as ReturnType<typeof useFleet>
  const sessionCalls = () => vi.mocked(apiGet).mock.calls.filter(c => /session/.test(String(c[0])))
  const costs: Record<string, number> = { a: 1, b: 2 }
  beforeEach(() => {
    vi.mocked(apiGet).mockImplementation(((url: string, init?: unknown) => {
      const m = /fleet\/(\w+)\/session/.exec(url)
      if (!m) return (defaults.apiGet as (u: string, i?: unknown) => Promise<unknown>)(url, init)
      const c = costs[m[1]]
      return c ? Promise.resolve({ session: { cost: c } }) : Promise.reject(new ApiError(404, 'no introspection'))
    }) as unknown as typeof apiGet)
  })

  it('fetches and counts a knight that appears after the first poll', async () => {
    vi.mocked(useFleet).mockImplementation(() => fleet(['a']))
    const view = renderDashboard()
    await waitFor(() => expect(screen.getAllByText('$1.00').length).toBeGreaterThan(0))
    expect(sessionCalls().length).toBe(1)
    vi.mocked(useFleet).mockImplementation(() => fleet(['a', 'b']))
    view.rerender(<BrowserRouter><DashboardPage /></BrowserRouter>)
    await waitFor(() => expect(screen.getAllByText('$3.00').length).toBeGreaterThan(0))
    expect(sessionCalls().length).toBe(2)
  })

  it('asks for each knight once, even when the fleet list is replaced', async () => {
    vi.mocked(useFleet).mockImplementation(() => fleet(['a']))
    const view = renderDashboard()
    await waitFor(() => expect(screen.getAllByText('$1.00').length).toBeGreaterThan(0))
    vi.mocked(useFleet).mockImplementation(() => fleet(['a']))
    view.rerender(<BrowserRouter><DashboardPage /></BrowserRouter>)
    vi.mocked(useFleet).mockImplementation(() => fleet(['a', 'b']))
    view.rerender(<BrowserRouter><DashboardPage /></BrowserRouter>)
    await waitFor(() => expect(screen.getAllByText('$3.00').length).toBeGreaterThan(0))
    vi.mocked(useFleet).mockImplementation(() => fleet(['a', 'b']))
    view.rerender(<BrowserRouter><DashboardPage /></BrowserRouter>)
    expect(sessionCalls().map(c => String(c[0]))).toEqual([
      expect.stringContaining('/fleet/a/session'),
      expect.stringContaining('/fleet/b/session'),
    ])
  })

  it('drops knights of another table when the fleet list changes', async () => {
    vi.mocked(useFleet).mockImplementation(() => fleet(['a', 'b']))
    const view = renderDashboard()
    await waitFor(() => expect(screen.getAllByText('$3.00').length).toBeGreaterThan(0))
    vi.mocked(useFleet).mockImplementation(() => fleet(['b']))
    view.rerender(<BrowserRouter><DashboardPage /></BrowserRouter>)
    await waitFor(() => expect(screen.queryByText('$3.00')).not.toBeInTheDocument())
    expect(screen.getAllByText('$2.00').length).toBeGreaterThan(0)
    expect(sessionCalls().length).toBe(2)
  })
})

describe('DashboardPage daily trend order (#645)', () => {
  afterEach(() => { vi.useRealTimers() })

  it('is chronological across New Year', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 0, 2, 12) })
    const at = (y: number, m: number, d: number, cost: number) => {
      const ts = new Date(y, m, d, 12).toISOString()
      return { type: 'result' as const, subject: `fleet.results.${ts}`, timestamp: ts, live: false, data: { knight: 'galahad', cost, success: true, task_id: ts } }
    }
    // newest first, as the gateway delivers them
    vi.mocked(useWebSocket).mockReturnValue({
      events: [at(2026, 0, 1, 3), at(2025, 11, 31, 2), at(2025, 11, 30, 1)], connected: true,
    } as unknown as ReturnType<typeof useWebSocket>)
    renderDashboard('/?costs=1')
    const heading = await screen.findByText(/Daily Cost Trend/i)
    const panel = heading.closest('div')!.parentElement!
    const costs = [...panel.querySelectorAll('.text-roundtable-gold.font-medium')].map(e => e.textContent)
    expect(costs.slice(-3)).toEqual(['$1.00', '$2.00', '$3.00'])
  })
})

describe('DashboardPage truncated chain list', () => {
  async function withChains(n: number, total: number | null) {
    vi.mocked(apiGetWithTotal).mockImplementation((async (url: string) =>
      url === '/api/chains?limit=500'
        ? { items: Array.from({ length: n }, (_, i) => ({ name: `c-${i}`, phase: 'Succeeded', steps: [] })), total }
        : { items: [], total: null }) as never)
  }

  it('says "showing 500 of N" when there are more chains than the page', async () => {
    await withChains(500, 731)
    renderDashboard()
    expect(await screen.findByTestId('chains-truncated')).toHaveTextContent('showing 500 of 731')
    // one list request, no second limit=1 call
    expect(vi.mocked(apiGetWithTotal)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(apiGet).mock.calls.some(c => String(c[0]).includes('limit=1'))).toBe(false)
  })

  it('shows no note with fewer than 500 chains', async () => {
    await withChains(2, 2)
    renderDashboard()
    await screen.findByText('c-0')
    expect(screen.queryByTestId('chains-truncated')).toBeNull()
  })

  it('shows fleet and chain failures instead of zeros', async () => {
    vi.mocked(useFleet).mockReturnValueOnce({ knights: [], loading: false, error: 'HTTP 500', refresh: vi.fn() } as never)
    vi.mocked(apiGet).mockImplementation((url: string) =>
      url.startsWith('/api/chains') ? Promise.reject(new Error('gateway down')) : Promise.resolve({}))
    renderDashboard()
    expect(screen.getByText(/Failed to load fleet: HTTP 500/)).toBeInTheDocument()
    expect(await screen.findByText(/Failed to load chains: gateway down/)).toBeInTheDocument()
  })

  it('shows a spinner while the first load is pending', () => {
    vi.mocked(useFleet).mockReturnValue({ knights: [], loading: true, error: null, refresh: vi.fn() } as never)
    renderDashboard()
    expect(screen.getByText('Loading…').closest('[role="status"]')).not.toBeNull()
    expect(screen.queryByText('0/0')).not.toBeInTheDocument()
    expect(screen.getByText('…')).toBeInTheDocument()
  })

  it('shows no spinner once the fleet has loaded', async () => {
    renderDashboard()
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())
  })
})

describe('DashboardPage scheduled chains', () => {
  it('shows "next in" for a scheduled chain that is not suspended', async () => {
    const orig = vi.mocked(apiGet).getMockImplementation()!
    // 3.5h, not 3h: until() floors to whole hours, so a fixture exactly 3h away reads "in 2h" once a few ms pass.
    const next = new Date(Date.now() + 3.5 * 3600_000).toISOString()
    vi.mocked(apiGet).mockImplementation(((url: string, init?: RequestInit) =>
      url === '/api/chains?limit=500'
        ? Promise.resolve([
          { name: 'nightly', phase: 'Succeeded', schedule: '0 6 * * *', nextScheduledAt: next, steps: [] },
          { name: 'paused', phase: 'Succeeded', schedule: '0 6 * * *', suspend: true, nextScheduledAt: next, steps: [] },
        ])
        : orig(url, init)) as typeof apiGet)
    try {
      renderDashboard()
      expect(await screen.findByText(/^next in 3h/)).toBeInTheDocument()
      expect(screen.getAllByText(/^next in/)).toHaveLength(1)
    } finally {
      vi.mocked(apiGet).mockImplementation(orig)
    }
  })
})

describe('DashboardPage first run', () => {
  const emptyFleet = { knights: [], loading: false, error: null } as unknown as ReturnType<typeof useFleet>

  it('shows the first-run panel in the fleet panel when the fleet is empty', () => {
    vi.mocked(useFleet).mockReturnValue(emptyFleet)
    renderDashboard()
    expect(screen.getByRole('heading', { name: 'No knights yet' })).toBeInTheDocument()
    expect(screen.queryByText('No knights found')).not.toBeInTheDocument()
  })

  it('hides the first-run panel while loading', () => {
    vi.mocked(useFleet).mockReturnValue({ ...emptyFleet, loading: true } as unknown as ReturnType<typeof useFleet>)
    renderDashboard()
    expect(screen.queryByRole('heading', { name: 'No knights yet' })).not.toBeInTheDocument()
  })

  it('hides the first-run panel on a failed request and keeps the error', () => {
    vi.mocked(useFleet).mockReturnValue({ ...emptyFleet, error: 'boom' } as unknown as ReturnType<typeof useFleet>)
    renderDashboard()
    expect(screen.queryByRole('heading', { name: 'No knights yet' })).not.toBeInTheDocument()
    expect(screen.getByText('Failed to load fleet: boom')).toBeInTheDocument()
  })

  it('hides the first-run panel with one knight', () => {
    vi.mocked(useFleet).mockReturnValue({
      knights: [{ name: 'galahad', domain: 'x', status: 'online', ready: true, restarts: 0, age: '1h', image: '', labels: {}, phase: 'Ready' }],
      loading: false,
      error: null,
    } as unknown as ReturnType<typeof useFleet>)
    renderDashboard()
    expect(screen.queryByRole('heading', { name: 'No knights yet' })).not.toBeInTheDocument()
  })
})

describe('DashboardPage cost by chain (#515)', () => {
  function withCostChains(chains: Array<Record<string, unknown>>) {
    const orig = defaults.apiGet as typeof apiGet
    vi.mocked(apiGet).mockImplementation(((url: string, init?: RequestInit) =>
      url === '/api/chains?limit=500'
        ? Promise.resolve(chains)
        : orig(url, init)) as typeof apiGet)
  }
  const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString()

  it('shows one row per template with the summed cost and run count', async () => {
    withCostChains([
      { name: 'digest-1', runTemplate: 'digest', phase: 'Succeeded', startTime: at(30), completionTime: at(20), costUSD: '0.10', steps: [] },
      { name: 'digest-2', runTemplate: 'digest', phase: 'Succeeded', startTime: at(90), completionTime: at(80), costUSD: '0.20', steps: [] },
      { name: 'digest-3', runTemplate: 'digest', phase: 'Succeeded', startTime: at(150), completionTime: at(140), costUSD: '0.30', steps: [] },
    ])
    renderDashboard('/?costs=1')
    const table = await screen.findByRole('table', { name: 'Cost by chain' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(1)
    expect(within(rows[0]).getByText('digest')).toBeInTheDocument()
    expect(within(rows[0]).getByText('3')).toBeInTheDocument()
    expect(within(rows[0]).getByText('$0.60')).toBeInTheDocument()
  })

  it('shows a dash, not $0, for a chain without cost data', async () => {
    withCostChains([
      { name: 'quiet', phase: 'Succeeded', startTime: at(10), completionTime: at(5), steps: [] },
    ])
    renderDashboard('/?costs=1')
    const table = await screen.findByRole('table', { name: 'Cost by chain' })
    const row = within(table).getAllByRole('row')[1]
    expect(within(row).getByText('—')).toBeInTheDocument()
    expect(within(row).queryByText('$0.00')).toBeNull()
  })

  it('marks the notional part of a chain cost', async () => {
    withCostChains([
      { name: 'sub', phase: 'Succeeded', startTime: at(10), completionTime: at(5), costUSD: '0.50', notionalCostUSD: '0.50', steps: [] },
    ])
    renderDashboard('/?costs=1')
    const table = await screen.findByRole('table', { name: 'Cost by chain' })
    expect(within(table).getByText('notional')).toBeInTheDocument()
  })

  it('leaves out chains older than the selected range', async () => {
    withCostChains([
      { name: 'old', phase: 'Succeeded', startTime: at(60 * 24 * 10), completionTime: at(60 * 24 * 10), costUSD: '4', steps: [] },
    ])
    renderDashboard('/?costs=1')
    expect(await screen.findByText('No chain runs in this range')).toBeInTheDocument()
  })
})

describe('DashboardPage cost CSV download (#514)', () => {
  const result = (knight: string, taskId: string, cost: number) => ({
    type: 'result' as const,
    subject: `fleet.results.${taskId}`,
    timestamp: new Date().toISOString(),
    live: true,
    data: { knight, cost, success: true, task_id: taskId },
  })

  it('downloads the panel figures as CSV', async () => {
    const user = userEvent.setup()
    const events = [result('galahad', 't-1', 0.5), result('lancelot', 't-2', 0.25), result('=cmd', 't-3', 0.1)]
    vi.mocked(useWebSocket).mockReturnValue({ events, connected: true } as unknown as ReturnType<typeof useWebSocket>)
    const createObjectURL = vi.fn(() => 'blob:cost')
    const revokeObjectURL = vi.fn()
    const urlApi = URL as unknown as Record<string, unknown>
    urlApi.createObjectURL = createObjectURL
    urlApi.revokeObjectURL = revokeObjectURL
    const clicks: HTMLAnchorElement[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(this)
    })

    try {
      renderDashboard('/?costs=1')
      const button = screen.getByRole('button', { name: 'Download CSV' })
      expect(screen.getByTestId('cost-coverage')).toBeInTheDocument()
      await user.click(button)

      expect(createObjectURL).toHaveBeenCalledTimes(1)
      const blob = createObjectURL.mock.calls[0][0] as Blob
      expect(blob.type).toBe('text/csv;charset=utf-8')
      const text = await blob.text()
      expect(text).toContain('Knight,Cost (USD),Tasks,Failed\r\n')
      expect(text).toContain('galahad,0.5,1,0\r\n')
      expect(text).toContain('lancelot,0.25,1,0\r\n')
      expect(text).toContain("'=cmd,0.1,1,0")
      expect(text).toContain('Top tasks\r\n')
      expect(clicks[0].download).toBe('roundtable-costs.csv')
      expect(clicks[0].href).toBe('blob:cost')
      expect(clicks[0].isConnected).toBe(false)
      await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith('blob:cost'))
    } finally {
      click.mockRestore()
      delete urlApi.createObjectURL
      delete urlApi.revokeObjectURL
    }
  })
})

describe('DashboardPage table filter', () => {
  it('counts only events of the selected table (and untagged ones)', async () => {
    const ts = new Date(Date.now() - 3600_000).toISOString()
    const ev = (table: string | undefined, id: string) => ({
      type: 'task' as const, subject: `x.tasks.${id}`, timestamp: ts, table, data: { task: id },
    })
    vi.mocked(useWebSocket).mockReturnValue({
      events: [ev('a', 't1'), ev('b', 't2'), ev('b', 't3'), ev(undefined, 't4')], connected: true,
    } as unknown as ReturnType<typeof useWebSocket>)
    vi.mocked(apiGet).mockImplementation((url: string) => Promise.resolve(url.startsWith('/api/chains') || url.startsWith('/api/fleet') ? [] : {}) as never)
    window.history.pushState({}, '', '/?table=a')
    try {
      renderDashboard()
      const card = screen.getByText('Tasks Dispatched').closest('div')!.parentElement!
      expect(card).toHaveTextContent('2')
      await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    } finally {
      window.history.pushState({}, '', '/')
    }
  })
})

describe('DashboardPage chains load error', () => {
  it('shows a failed chains load as an error, not as "No chains configured"', async () => {
    vi.mocked(apiGetWithTotal).mockRejectedValue(new Error('gateway down'))
    renderDashboard()
    expect(await screen.findByText(/Failed to load chains: gateway down/)).toBeInTheDocument()
    expect(screen.queryByText('No chains configured')).not.toBeInTheDocument()
  })
})

describe('DashboardPage figures', () => {
  const result = (i: number, knight: string, cost: number, success = true) => ({
    type: 'result' as const, subject: `fleet.results.t${i}`, timestamp: `2026-01-01T00:00:${String(i).padStart(2, '0')}Z`,
    data: { knight, cost, success, task_id: `t${i}` },
  })
  const task = (i: number) => ({
    type: 'task' as const, subject: `fleet.tasks.t${i}`, timestamp: `2026-01-01T01:00:${String(i).padStart(2, '0')}Z`,
    data: { task_id: `t${i}` },
  })
  const panel = (heading: RegExp) => screen.getByRole('heading', { name: heading }).closest('div.rounded-xl') as HTMLElement
  const setEvents = (events: unknown[]) =>
    vi.mocked(useWebSocket).mockReturnValue({ events, connected: true } as unknown as ReturnType<typeof useWebSocket>)

  it('counts Running and StepRunning chains as active, and no other phase', async () => {
    vi.mocked(apiGetWithTotal).mockImplementation((async () => ({
      items: [
        { name: 'c1', phase: 'Running', steps: [] }, { name: 'c2', phase: 'StepRunning', steps: [] },
        { name: 'c3', phase: 'StepRunning', steps: [] }, { name: 'c4', phase: 'Succeeded', steps: [] },
        { name: 'c5', phase: 'Failed', steps: [] }, { name: 'c6', phase: 'Pending', steps: [] },
      ],
      total: null,
    })) as never)
    renderDashboard()
    await screen.findByText('c6')
    expect(statValue('Active Chains')).toBe('3')
  })

  it('counts dispatched tasks, completed results and failures separately', () => {
    setEvents([task(1), task(2), task(3), task(4), result(5, 'a', 1), result(6, 'b', 1, false), result(7, 'c', 1)])
    renderDashboard()
    expect(statValue('Tasks Dispatched')).toBe('4')
    expect(statValue('Completed')).toBe('3')
    expect(statValue('Failures')).toBe('1')
  })

  it('shows the 10 newest events in the activity feed', () => {
    setEvents(Array.from({ length: 12 }, (_, i) => result(i, `knight${String(i).padStart(2, '0')}`, 0)))
    renderDashboard()
    const feed = panel(/Recent Activity/)
    expect(within(feed).getByText('knight00')).toBeInTheDocument()
    expect(within(feed).getByText('knight09')).toBeInTheDocument()
    expect(within(feed).queryByText('knight10')).toBeNull()
    expect(within(feed).queryByText('knight11')).toBeNull()
  })

  it('lists the five costliest knights, most expensive first', () => {
    setEvents(Array.from({ length: 7 }, (_, i) => result(i, `knight${i}`, (i + 1) * 10)))
    renderDashboard()
    const rows = within(panel(/Cost by Knight/)).getAllByText(/knight\d/).map((e) => e.textContent?.replace(/^\S+\s/, '').trim())
    expect(rows).toEqual(['knight6', 'knight5', 'knight4', 'knight3', 'knight2'])
    expect(within(panel(/Cost by Knight/)).getByText('$70.00')).toBeInTheDocument()
    expect(within(panel(/Cost by Knight/)).getByText('$30.00')).toBeInTheDocument()
    expect(within(panel(/Cost by Knight/)).queryByText('$20.00')).toBeNull()
  })
})

// What the Command Center shows for each state of its inputs (mutation survivors, #874).
describe('DashboardPage behaviour details', () => {
  const knightOf = (name: string, status = 'online', domain = 'x') => ({
    name, domain, status, ready: status === 'online', restarts: 0, age: '1h', image: '', labels: {}, phase: 'Ready',
  })
  const fleetState = (knights: unknown[], extra: Record<string, unknown> = {}) =>
    ({ knights, loading: false, error: null, refresh: vi.fn(), ...extra }) as unknown as ReturnType<typeof useFleet>
  const setFleet = (knights: unknown[], extra: Record<string, unknown> = {}) =>
    vi.mocked(useFleet).mockImplementation(() => fleetState(knights, extra))
  const setEvents = (events: unknown[]) =>
    vi.mocked(useWebSocket).mockReturnValue({ events, connected: true } as unknown as ReturnType<typeof useWebSocket>)
  const statCard = (label: string) => screen.getByText(label, { selector: 'p' }).closest('div.rounded-xl') as HTMLElement
  const panel = (heading: RegExp) => screen.getByRole('heading', { name: heading }).closest('div.rounded-xl') as HTMLElement
  const withChains = (items: Array<Record<string, unknown>>) =>
    vi.mocked(apiGetWithTotal).mockImplementation((async () => ({ items, total: null })) as never)
  const result = (i: number, knight: string | undefined, cost: unknown, extra: Record<string, unknown> = {}) => ({
    type: 'result' as const, subject: `fleet.results.t${i}`, timestamp: `2026-01-01T00:00:${String(i).padStart(2, '0')}Z`,
    data: { knight, cost, success: true, task_id: `t${i}` }, ...extra,
  })

  describe('running tasks tile', () => {
    const t = (taskId: string, status: string) => [taskId, { taskId, knight: 'galahad', status, startedAt: '' }] as const
    const setRunning = (...tasks: Array<readonly [string, unknown]>) => {
      runningState.current = { ...runningState.current, tasks: new Map(tasks) as never }
    }
    afterEach(() => { runningState.current = { tasks: new Map(), loading: false, error: null, unavailable: false } })

    it('shows 0 and no stale or lost detail when nothing runs', () => {
      renderDashboard()
      expect(statValue('Running Tasks')).toBe('0')
      const card = screen.getByRole('link', { name: 'Running tasks' })
      expect(card).not.toHaveTextContent('stale')
      expect(card).not.toHaveTextContent('lost')
    })

    it('counts running tasks and shows no detail for them', () => {
      setRunning(t('a', 'running'))
      renderDashboard()
      expect(statValue('Running Tasks')).toBe('1')
      expect(screen.getByRole('link', { name: 'Running tasks' })).not.toHaveTextContent(/stale|lost/)
    })

    it('shows a "stale" detail only when a task is stale', () => {
      setRunning(t('a', 'running'), t('b', 'stale'))
      renderDashboard()
      const card = screen.getByRole('link', { name: 'Running tasks' })
      expect(card).toHaveTextContent('1 stale')
      expect(card).not.toHaveTextContent('lost')
      expect(card).not.toHaveTextContent('•')
    })

    it('shows "lost" next to "stale" when both exist', () => {
      setRunning(t('a', 'lost'), t('b', 'stale'))
      renderDashboard()
      const card = screen.getByRole('link', { name: 'Running tasks' })
      expect(card).toHaveTextContent('1 stale • 1 lost')
      expect(card).toHaveTextContent('1 lost')
    })

    it('shows only the lost detail when nothing is stale', () => {
      setRunning(t('a', 'lost'))
      renderDashboard()
      const card = screen.getByRole('link', { name: 'Running tasks' })
      expect(card).toHaveTextContent('1 lost')
      expect(card).not.toHaveTextContent('stale')
    })

    it('counts only running tasks of the selected table, and those without a table under "none"', () => {
      const tt = (id: string, table?: string) => [id, { taskId: id, knight: 'galahad', status: 'running', startedAt: '', table }] as const
      setRunning(tt('a', 'a'), tt('b', 'b'), tt('c', 'b'), tt('d'))
      // the chains request carries the table, which the default api mock does not answer with a list
      withChains([])
      window.history.replaceState(null, '', '/?table=b')
      renderDashboard()
      expect(statValue('Running Tasks')).toBe('2')
    })

    it('shows the exact lost detail text', () => {
      setRunning(t('a', 'lost'), t('b', 'lost'))
      renderDashboard()
      expect(screen.getByRole('link', { name: 'Running tasks' })).toHaveTextContent(/^.*2 lost$/)
      expect(screen.getByText('2 lost')).toBeInTheDocument()
    })

    it('shows a dash when the running list is unavailable', () => {
      runningState.current = { ...runningState.current, unavailable: true }
      renderDashboard()
      expect(statValue('Running Tasks')).toBe('—')
    })

    it('follows the running list when it changes after the first render', () => {
      const view = renderDashboard()
      expect(statValue('Running Tasks')).toBe('0')
      setRunning(t('a', 'running'), t('b', 'running'))
      view.rerender(<BrowserRouter><DashboardPage /></BrowserRouter>)
      expect(statValue('Running Tasks')).toBe('2')
    })
  })

  describe('fleet panel', () => {
    it('shows each knight as online or offline, and counts the online ones', () => {
      setFleet([knightOf('alpha'), knightOf('beta', 'offline')])
      renderDashboard()
      const fleet = panel(/Fleet/)
      const alpha = within(fleet).getByText('alpha')
      const beta = within(fleet).getByText('beta')
      const tileA = alpha.parentElement!
      const tileB = beta.parentElement!
      expect(within(tileA).getByText('online')).toBeInTheDocument()
      expect(within(tileA).queryByText('offline')).toBeNull()
      expect(within(tileB).getByText('offline')).toBeInTheDocument()
      expect(within(tileB).queryByText('online')).toBeNull()
      expect(statValue('Knights Online')).toBe('1/2')
    })

    it('lists the first twelve knights by name and counts the rest', () => {
      setFleet(Array.from({ length: 14 }, (_, i) => knightOf(`k${String(13 - i).padStart(2, '0')}`)))
      renderDashboard()
      const fleet = panel(/Fleet/)
      expect(within(fleet).getByText('k00')).toBeInTheDocument()
      expect(within(fleet).getByText('k11')).toBeInTheDocument()
      expect(within(fleet).queryByText('k12')).toBeNull()
      expect(within(fleet).queryByText('k13')).toBeNull()
      expect(within(fleet).getAllByText(/^k\d\d$/).map((e) => e.textContent)).toEqual(
        Array.from({ length: 12 }, (_, i) => `k${String(i).padStart(2, '0')}`))
      expect(within(fleet).getByText('+2 more — see View all')).toBeInTheDocument()
    })

    it('shows no "more" note at exactly twelve knights', () => {
      setFleet(Array.from({ length: 12 }, (_, i) => knightOf(`k${i}`)))
      renderDashboard()
      expect(screen.queryByText(/more — see View all/)).toBeNull()
    })

    it('shows the count while a refresh is loading but knights are known', async () => {
      setFleet([knightOf('alpha')], { loading: true })
      renderDashboard()
      await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull())
      expect(statValue('Knights Online')).toBe('1/1')
      expect(screen.queryByText('Knights unknown')).toBeNull()
    })

    it('shows "Knights unknown" and the empty state while the first fleet load is pending', () => {
      setFleet([], { loading: true })
      renderDashboard()
      expect(screen.getByText('Knights unknown')).toBeInTheDocument()
      expect(screen.getByText('No knights found')).toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: 'No knights yet' })).toBeNull()
    })

    it('shows "Knights unknown" and the error, not a count, when the fleet failed', async () => {
      setFleet([knightOf('alpha')], { error: 'HTTP 500' })
      renderDashboard()
      await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull())
      expect(screen.getByText('Knights unknown')).toBeInTheDocument()
      expect(screen.getByText(/Failed to load fleet: HTTP 500/)).toBeInTheDocument()
      expect(screen.queryByText('Loading…')).toBeNull()
    })

    it('does not treat a failed empty fleet as pending', async () => {
      setFleet([], { loading: true, error: 'HTTP 500' })
      renderDashboard()
      await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull())
      expect(statValue('Knights Online')).toBe('0/0')
    })

    it('shows a count of knights not ready once the fleet loaded', () => {
      setFleet([knightOf('alpha'), knightOf('beta', 'offline')])
      renderDashboard()
      expect(screen.getByText('1 knight not ready')).toBeInTheDocument()
    })
  })

  describe('error banners', () => {
    it('shows no error banner without errors', () => {
      renderDashboard()
      expect(screen.queryByText(/Failed to load/)).toBeNull()
    })

    it('shows only the failed source', async () => {
      withChains([])
      vi.mocked(apiGetWithTotal).mockRejectedValue(new Error('gateway down'))
      renderDashboard()
      expect(await screen.findByText(/Failed to load chains: gateway down/)).toBeInTheDocument()
      expect(screen.queryByText(/Failed to load fleet/)).toBeNull()
    })

    it('shows the fleet error alone when chains loaded', () => {
      setFleet([], { error: 'boom' })
      renderDashboard()
      expect(screen.getByText(/Failed to load fleet: boom/)).toBeInTheDocument()
      expect(screen.queryByText(/Failed to load chains/)).toBeNull()
    })

    it('shows a spinner and the empty chains state while chains load', async () => {
      vi.mocked(apiGetWithTotal).mockImplementation((() => new Promise(() => {})) as never)
      renderDashboard()
      expect(screen.getByText('Loading…').closest('[role="status"]')).not.toBeNull()
      expect(screen.getByText('No chains configured')).toBeInTheDocument()
      expect(statValue('Active Chains')).toBe('0')
    })

    it('shows "could not be loaded" and no spinner after a chains error', async () => {
      vi.mocked(apiGetWithTotal).mockRejectedValue(new Error('down'))
      renderDashboard()
      expect(await screen.findByText('Chains could not be loaded.')).toBeInTheDocument()
      expect(screen.queryByRole('status')).toBeNull()
    })
  })

  describe('cost by knight', () => {
    it('shows an empty state without results', () => {
      renderDashboard()
      expect(screen.getByText('No cost data yet')).toBeInTheDocument()
    })

    it('adds up the costs of one knight and scales the bars to the biggest', () => {
      setEvents([result(1, 'galahad', 1), result(2, 'galahad', 3), result(3, 'lancelot', 2)])
      renderDashboard()
      const p = panel(/Cost by Knight/)
      expect(within(p).getByText('$4.00')).toBeInTheDocument()
      expect(within(p).getByText('$2.00')).toBeInTheDocument()
      expect(statValue('Session Cost')).toBe('$6.00')
      const bars = Array.from(p.querySelectorAll('[style*="width"]')) as HTMLElement[]
      expect(bars.map((b) => b.style.width)).toEqual(['100%', '50%'])
    })

    it('ignores results without a knight and costs that are not numbers', () => {
      setEvents([result(1, undefined, 5), result(2, 'galahad', '7'), result(3, 'lancelot', 2)])
      renderDashboard()
      const p = panel(/Cost by Knight/)
      expect(within(p).getByText('$2.00')).toBeInTheDocument()
      expect(within(p).queryByText('$5.00')).toBeNull()
      expect(within(p).queryByText('$7.00')).toBeNull()
      expect(within(p).getByText(/lancelot/)).toBeInTheDocument()
      expect(statValue('Session Cost')).toBe('$2.00')
    })

    it('draws no bar for a knight whose costs are all zero', () => {
      setEvents([result(1, 'galahad', 0)])
      renderDashboard()
      const p = panel(/Cost by Knight/)
      expect(within(p).getByText(/galahad/)).toBeInTheDocument()
      expect(within(p).getByText('$0.0000')).toBeInTheDocument()
      expect((p.querySelector('[style*="width"]') as HTMLElement).style.width).toBe('0%')
    })

    it('updates the cost panel and its coverage when events arrive later', () => {
      const view = renderDashboard('/?costs=1')
      expect(screen.getByTestId('cost-coverage')).toHaveTextContent('no recent events')
      setEvents([result(1, 'galahad', 1.5)])
      view.rerender(<BrowserRouter><DashboardPage /></BrowserRouter>)
      expect(screen.getByTestId('cost-coverage')).toHaveTextContent('last 1 events')
      expect(screen.getByText(/active knights/).parentElement!.parentElement).toHaveTextContent('1 tasks')
    })
  })

  describe('chains panel', () => {
    it('shows step counts and phases, with Pending for a chain without a phase', async () => {
      withChains([
        { name: 'one', phase: 'Succeeded', steps: [{}, {}] },
        { name: 'two', steps: undefined },
      ])
      renderDashboard()
      await screen.findByText('two')
      const p = panel(/Chains/)
      const rowOne = within(p).getByText('one').parentElement!
      const rowTwo = within(p).getByText('two').parentElement!
      expect(rowOne).toHaveTextContent('2 steps')
      expect(rowOne).toHaveTextContent('Succeeded')
      expect(rowTwo).toHaveTextContent('0 steps')
      expect(rowTwo).toHaveTextContent('Pending')
      expect(within(p).queryByText('No chains configured')).toBeNull()
    })

    it('shows no "next" for a scheduled chain without a next time', async () => {
      withChains([{ name: 'sched', phase: 'Succeeded', schedule: '0 6 * * *', steps: [] }])
      renderDashboard()
      await screen.findByText('sched')
      expect(screen.queryByText(/^next /)).toBeNull()
    })

    it('shows no "next" for an unscheduled chain with a next time', async () => {
      const next = new Date(Date.now() + 3.5 * 3600_000).toISOString()
      withChains([{ name: 'plain', phase: 'Succeeded', nextScheduledAt: next, steps: [] }])
      renderDashboard()
      await screen.findByText('plain')
      expect(screen.queryByText(/^next /)).toBeNull()
    })

    it('counts a Running chain as active', async () => {
      withChains([{ name: 'r', phase: 'Running', steps: [] }])
      renderDashboard()
      await screen.findByText('r')
      expect(statValue('Active Chains')).toBe('1')
    })

    it('shows zero active chains when none run', async () => {
      withChains([{ name: 'r', phase: 'Succeeded', steps: [] }])
      renderDashboard()
      await screen.findByText('r')
      expect(statValue('Active Chains')).toBe('0')
    })
  })

  describe('failures tile', () => {
    it('shows the count and an icon when there are failures', () => {
      setEvents([result(1, 'galahad', 1, { data: { knight: 'galahad', cost: 1, success: false } })])
      renderDashboard()
      expect(statValue('Failures')).toBe('1')
      expect(statCard('Failures').querySelector('svg')).not.toBeNull()
    })

    it('shows 0 and no icon when there are none', () => {
      setEvents([result(1, 'galahad', 1)])
      renderDashboard()
      expect(statValue('Failures')).toBe('0')
      expect(statCard('Failures').querySelector('svg')).toBeNull()
    })
  })

  describe('recent activity', () => {
    const taskEv = (subject: string, ts: string) => ({ type: 'task' as const, subject, timestamp: ts, data: {} })

    it('says it is waiting when there are no events and not otherwise', () => {
      const view = renderDashboard()
      expect(within(panel(/Recent Activity/)).getByText('Waiting for activity...')).toBeInTheDocument()
      view.unmount()
      setEvents([result(1, 'galahad', 1)])
      renderDashboard()
      expect(within(panel(/Recent Activity/)).queryByText('Waiting for activity...')).toBeNull()
    })

    it('marks tasks as sent and results as received, with the knight emoji or a robot', () => {
      setEvents([
        taskEv('fleet.tasks.security.t1', '2026-01-01T00:00:05Z'),
        result(1, 'merlin-unknown', 0),
      ])
      renderDashboard()
      const feed = within(panel(/Recent Activity/))
      const sent = feed.getByText('galahad').parentElement!
      const received = feed.getByText('merlin-unknown').parentElement!
      expect(sent.children[0]).toHaveTextContent('📤')
      expect(sent.children[1]).not.toHaveTextContent('🤖') // galahad has its own emoji
      expect(received.children[0]).toHaveTextContent('📥')
      expect(received.children[1]).toHaveTextContent(getKnightConfig('merlin-unknown').emoji)
    })

    it('shows the robot for an event without a knight, and its domain or type instead of a name', () => {
      setEvents([
        taskEv('fleet.tasks.nobody.t1', '2026-01-01T00:00:05Z'),
        { type: 'mission', subject: 'fleet.mission.m1', timestamp: '2026-01-01T00:00:06Z', data: {} },
      ])
      renderDashboard()
      const feed = within(panel(/Recent Activity/))
      const byDomain = feed.getByText('nobody').parentElement!
      const byType = feed.getByText('mission').parentElement!
      expect(byDomain.children[0]).toHaveTextContent('📤')
      expect(byDomain.children[1]).toHaveTextContent('🤖')
      expect(byType.children[0]).toHaveTextContent('📥')
      expect(byType.children[1]).toHaveTextContent('🤖')
    })

    it('resolves task domains through the fleet, also when the fleet arrives later', () => {
      setFleet([])
      setEvents([taskEv('fleet.tasks.zeta.t1', '2026-01-01T00:00:05Z')])
      const view = renderDashboard()
      const feed = () => panel(/Recent Activity/)
      expect(feed()).toHaveTextContent('zeta')
      setFleet([knightOf('zed-knight', 'online', 'zeta')])
      view.rerender(<BrowserRouter><DashboardPage /></BrowserRouter>)
      expect(feed()).toHaveTextContent('zed-knight')
    })
  })

  describe('cost by chain range', () => {
    const day = 24 * 3600_000
    const run = (name: string, daysAgo: number) => {
      const t = new Date(Date.now() - daysAgo * day).toISOString()
      return { name, phase: 'Succeeded', startTime: t, completionTime: t, costUSD: '1.00', steps: [] }
    }
    const rowsOf = () => within(screen.getByRole('table', { name: 'Cost by chain' })).getAllByRole('row').slice(1).map((r) => r.textContent ?? '')

    it('narrows and widens the range from 24h to 7 days to 30 days', async () => {
      const user = userEvent.setup()
      withChains([run('today', 0.2), run('lastweek', 3), run('lastmonth', 20), run('ancient', 40)])
      renderDashboard('/?costs=1')
      await screen.findByRole('table', { name: 'Cost by chain' })
      expect(screen.getByRole('button', { name: 'Last 7 days' })).toHaveAttribute('aria-pressed', 'true')
      expect(rowsOf().map((r) => /today|lastweek|lastmonth|ancient/.exec(r)![0]).sort()).toEqual(['lastweek', 'today'])
      await user.click(screen.getByRole('button', { name: 'Last 24h' }))
      expect(rowsOf().map((r) => /today|lastweek|lastmonth|ancient/.exec(r)![0])).toEqual(['today'])
      await user.click(screen.getByRole('button', { name: 'Last 30 days' }))
      expect(rowsOf().map((r) => /today|lastweek|lastmonth|ancient/.exec(r)![0]).sort()).toEqual(['lastmonth', 'lastweek', 'today'])
    })
  })

  describe('session cost refresh', () => {
    const live = (i: number, knight: string, extra: Record<string, unknown> = {}) =>
      ({ ...result(i, knight, 0.5), live: true, ...extra })
    const sessionCalls = () => vi.mocked(apiGet).mock.calls.filter((c) => /fleet\/\w+\/session/.test(String(c[0])))
    const sleep = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
    let sessionCost = 1
    // The debounce is waited out on a fake clock; time still passes for waitFor.
    beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }) })
    afterEach(() => { vi.useRealTimers() })
    beforeEach(() => {
      sessionCost = 1
      vi.mocked(apiGet).mockImplementation(((url: string, init?: unknown) => {
        const m = /fleet\/(\w+)\/session/.exec(url)
        if (!m) return (defaults.apiGet as (u: string, i?: unknown) => Promise<unknown>)(url, init)
        if (m[1] === 'galahad') return Promise.resolve({ session: { cost: sessionCost } })
        return Promise.reject(new ApiError(404, 'no introspection'))
      }) as unknown as typeof apiGet)
    })

    it('ignores results that are not live, tasks, and knights without session stats', async () => {
      const view = renderDashboard()
      await waitFor(() => expect(screen.getAllByText('$1.00').length).toBeGreaterThan(0))
      const before = sessionCalls().length
      setEvents([
        result(1, 'galahad', 0.5),
        { type: 'task', subject: 'fleet.tasks.security.t9', timestamp: '2026-01-01T00:00:09Z', live: true, data: { knight: 'galahad' } },
        live(2, 'lancelot'),
      ])
      view.rerender(<BrowserRouter><DashboardPage /></BrowserRouter>)
      await sleep(SESSION_COST_REFRESH_MS + 400)
      expect(sessionCalls().length).toBe(before)
    }, 10000)

    it('fetches once per event, not again when the same events are passed again', async () => {
      const view = renderDashboard()
      await waitFor(() => expect(screen.getAllByText('$1.00').length).toBeGreaterThan(0))
      const before = sessionCalls().length
      const evs = [live(1, 'galahad')]
      setEvents(evs)
      sessionCost = 2
      view.rerender(<BrowserRouter><DashboardPage /></BrowserRouter>)
      await waitFor(() => expect(screen.getAllByText('$2.00').length).toBeGreaterThan(0), { timeout: 4000 })
      expect(sessionCalls().length - before).toBe(1)
      setEvents([...evs])
      view.rerender(<BrowserRouter><DashboardPage /></BrowserRouter>)
      await sleep(SESSION_COST_REFRESH_MS + 400)
      expect(sessionCalls().length - before).toBe(1)
    }, 15000)

    it('fetches a knight once per debounce window, and again for a result after the window', async () => {
      const view = renderDashboard()
      await waitFor(() => expect(screen.getAllByText('$1.00').length).toBeGreaterThan(0))
      const before = sessionCalls().length
      const rerender = (evs: unknown[]) => {
        setEvents(evs)
        view.rerender(<BrowserRouter><DashboardPage /></BrowserRouter>)
      }
      rerender([live(1, 'galahad')])
      await sleep(SESSION_COST_REFRESH_MS / 2)
      rerender([live(1, 'galahad'), live(2, 'galahad')])
      expect(sessionCalls().length - before).toBe(0)
      await sleep(SESSION_COST_REFRESH_MS / 2 + 100)
      expect(sessionCalls().length - before).toBe(1)
      // a result after the window starts a new one; nothing fires early
      rerender([live(1, 'galahad'), live(2, 'galahad'), live(3, 'galahad')])
      await sleep(SESSION_COST_REFRESH_MS - 300)
      expect(sessionCalls().length - before).toBe(1)
      await sleep(600)
      expect(sessionCalls().length - before).toBe(2)
    }, 15000)

    it('does not fetch after the page is closed during the debounce', async () => {
      const view = renderDashboard()
      await waitFor(() => expect(screen.getAllByText('$1.00').length).toBeGreaterThan(0))
      const before = sessionCalls().length
      setEvents([live(1, 'galahad')])
      view.rerender(<BrowserRouter><DashboardPage /></BrowserRouter>)
      view.unmount()
      await sleep(SESSION_COST_REFRESH_MS + 400)
      expect(sessionCalls().length).toBe(before)
    }, 10000)
  })

  describe('cost CSV download', () => {
    it('adds the download link to the page while clicking it', async () => {
      const user = userEvent.setup()
      const urlApi = URL as unknown as Record<string, unknown>
      urlApi.createObjectURL = vi.fn(() => 'blob:x')
      urlApi.revokeObjectURL = vi.fn()
      let attached = false
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        attached = this.isConnected && document.body.contains(this)
      })
      try {
        renderDashboard('/?costs=1')
        await user.click(screen.getByRole('button', { name: 'Download CSV' }))
        expect(attached).toBe(true)
      } finally {
        click.mockRestore()
        delete urlApi.createObjectURL
        delete urlApi.revokeObjectURL
      }
    })
  })
})
