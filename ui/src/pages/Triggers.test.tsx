import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { TriggersPage, TriggerDetailPage, TriggersTable } from './Triggers'
import { apiGet } from '../lib/api'
import type { Trigger } from '../lib/triggers'
import { toneClasses } from '../lib/tone'

vi.mock('../lib/api', () => ({ apiGet: vi.fn() }))
const mockApiGet = vi.mocked(apiGet)

function trig(over: Partial<Trigger>): Trigger {
  return {
    name: 't', namespace: 'roundtable', source: { type: 'schedule', detail: '0 3 * * *' },
    targetChain: 'nightly-scan', concurrencyPolicy: 'Allow', suspended: false,
    recentFirings: [], activeRuns: [], conditions: [], ready: 'true', ...over,
  }
}

const three: Trigger[] = [
  trig({ name: 'nightly', activeRuns: ['run-1'], lastFiredAt: new Date().toISOString() }),
  trig({ name: 'on-event', source: { type: 'nats', detail: 'events.deploy' }, ready: 'false' }),
  trig({ name: 'hook', source: { type: 'webhook', detail: 'push · webhook, hmac auth' }, suspended: true }),
]

// A request that is still in flight when the assertions run; it settles on its own afterwards.
const slow = <T,>(value: T) => new Promise<T>(res => setTimeout(() => res(value), 400))

beforeEach(() => mockApiGet.mockReset())

describe('TriggersPage', () => {
  it('shows the empty state with a docs link when there are no triggers', async () => {
    mockApiGet.mockResolvedValue([])
    render(<MemoryRouter><TriggersPage /></MemoryRouter>)
    const empty = await screen.findByTestId('list-empty')
    expect(empty).toHaveTextContent('A Trigger starts a Chain')
    expect(within(empty).getByRole('link', { name: /docs/i })).toHaveAttribute('href', expect.stringContaining('github.com/roundtable-k8s'))
  })

  it('lists triggers with source type, target, active runs and state', async () => {
    mockApiGet.mockResolvedValue(three)
    render(<MemoryRouter><TriggersPage /></MemoryRouter>)
    const rows = (await screen.findAllByRole('row')).slice(1)
    expect(rows).toHaveLength(3)
    expect(screen.getByText(/3 triggers · What starts your chains/)).toBeInTheDocument()
    expect(rows[0]).toHaveTextContent('schedule')
    expect(rows[0]).toHaveTextContent('nightly-scan')
    expect(rows[0]).toHaveTextContent('Ready')
    expect(rows[1]).toHaveTextContent('nats')
    expect(rows[1]).toHaveTextContent('Not ready')
    expect(rows[2]).toHaveTextContent('webhook')
    expect(rows[2]).toHaveTextContent('Suspended')
    expect(within(rows[0]).getByRole('link', { name: 'nightly' })).toHaveAttribute('href', '/triggers/roundtable/nightly')
  })

  it('labels knight and mission targets without an empty chain link', async () => {
    mockApiGet.mockResolvedValue([
      trig({ name: 'k', targetChain: '', targetKind: 'knight', targetKnight: 'galahad' }),
      trig({ name: 'm', targetChain: '', targetKind: 'mission' }),
    ])
    render(<MemoryRouter><TriggersPage /></MemoryRouter>)
    const rows = (await screen.findAllByRole('row')).slice(1)
    expect(within(rows[0]).getByRole('link', { name: 'knight galahad' })).toHaveAttribute('href', '/fleet?knight=galahad')
    expect(within(rows[1]).getByRole('link', { name: 'mission' })).toHaveAttribute('href', '/missions')
    for (const l of screen.getAllByRole('link')) {
      expect(l.textContent).not.toBe('')
      expect(l.getAttribute('href')).not.toBe('/chains?chain=')
    }
  })

  it('shows an error banner when loading fails', async () => {
    mockApiGet.mockImplementation((url: string) => (url ? Promise.reject(new Error('boom')) : Promise.resolve([])))
    render(<MemoryRouter><TriggersPage /></MemoryRouter>)
    expect(await screen.findByText(/Failed to load triggers: boom/)).toBeInTheDocument()
  })
})

describe('TriggerDetailPage', () => {
  it('shows recent firings with skip reasons and run links', async () => {
    mockApiGet.mockResolvedValue(trig({
      name: 'nightly', activeRuns: ['run-2'],
      recentFirings: [
        { time: '2026-11-25T03:00:00Z', key: 'k1', run: 'run-2' },
        { time: '2026-11-24T03:00:00Z', key: 'k0', skipReason: 'ConcurrencyForbid' },
      ],
    }))
    render(
      <MemoryRouter initialEntries={['/triggers/roundtable/nightly']}>
        <Routes><Route path="/triggers/:namespace/:name" element={<TriggerDetailPage />} /></Routes>
      </MemoryRouter>,
    )
    const section = await screen.findByRole('region', { name: 'recent firings' })
    expect(mockApiGet).toHaveBeenCalledWith('/api/triggers/roundtable/nightly', expect.anything())
    expect(section).toHaveTextContent('Skipped: ConcurrencyForbid')
    expect(within(section).getByRole('link', { name: 'run-2' })).toHaveAttribute('href', '/chains?chain=run-2')
  })
})

describe('TriggerDetailPage active runs', () => {
  it('links each active run to its chain run', async () => {
    mockApiGet.mockResolvedValue(three[0])
    render(
      <MemoryRouter initialEntries={['/triggers/roundtable/nightly']}>
        <Routes><Route path="/triggers/:namespace/:name" element={<TriggerDetailPage />} /></Routes>
      </MemoryRouter>,
    )
    const section = await screen.findByRole('region', { name: 'active runs' })
    expect(within(section).getByRole('link', { name: 'run-1' })).toHaveAttribute('href', '/chains?chain=run-1')
  })
})

describe('TriggerDetailPage run refs for knight and mission triggers', () => {
  it.each([
    ['knight', { targetKind: 'knight' as const, targetKnight: 'galahad' }],
    ['mission', { targetKind: 'mission' as const }],
  ])('renders %s firing and active runs as plain text, not chain links', async (_k, target) => {
    mockApiGet.mockResolvedValue(trig({
      name: 'nightly', targetChain: '', ...target, activeRuns: ['task-active'],
      recentFirings: [{ time: '2026-11-25T03:00:00Z', key: 'k1', run: 'task-fired' }],
    }))
    render(
      <MemoryRouter initialEntries={['/triggers/roundtable/nightly']}>
        <Routes><Route path="/triggers/:namespace/:name" element={<TriggerDetailPage />} /></Routes>
      </MemoryRouter>,
    )
    const firings = await screen.findByRole('region', { name: 'recent firings' })
    const active = await screen.findByRole('region', { name: 'active runs' })
    expect(within(firings).getByText('task-fired')).toBeInTheDocument()
    expect(within(active).getByText('task-active')).toBeInTheDocument()
    expect(within(firings).queryByRole('link', { name: 'task-fired' })).toBeNull()
    expect(within(active).queryByRole('link', { name: 'task-active' })).toBeNull()
  })
})

describe('TriggerDetailPage back link', () => {
  it('goes to the triggers tab of Schedules', async () => {
    mockApiGet.mockResolvedValue(three[0])
    render(
      <MemoryRouter initialEntries={['/triggers/roundtable/nightly']}>
        <Routes><Route path="/triggers/:namespace/:name" element={<TriggerDetailPage />} /></Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByRole('link', { name: /All triggers/ })).toHaveAttribute('href', '/schedules?tab=triggers')
  })
})

describe('TriggersPage table filter', () => {
  it('requests only the selected table and re-requests without it', async () => {
    mockApiGet.mockResolvedValue([])
    render(<MemoryRouter initialEntries={['/triggers?table=alpha']}><TriggersPage /></MemoryRouter>)
    await screen.findByTestId('list-empty')
    expect(mockApiGet.mock.calls[0][0]).toBe('/api/triggers?table=alpha')
  })

  it('requests all tables when none is selected', async () => {
    mockApiGet.mockResolvedValue([])
    render(<MemoryRouter><TriggersPage /></MemoryRouter>)
    await screen.findByTestId('list-empty')
    expect(mockApiGet.mock.calls[0][0]).toBe('/api/triggers')
  })
})

describe('TriggerDetailPage request and fire history', () => {
  const renderAt = (path: string) => render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/triggers/:namespace/:name" element={<TriggerDetailPage />} /></Routes>
    </MemoryRouter>,
  )

  it('requests the trigger by encoded namespace and name, and only that URL', async () => {
    mockApiGet.mockResolvedValue(trig({ name: 'on push', namespace: 'team a' }))
    renderAt('/triggers/team%20a/on%20push')
    await screen.findByRole('region', { name: 'recent firings' })
    const triggerCalls = mockApiGet.mock.calls.map(c => c[0]).filter(u => u?.startsWith('/api/triggers'))
    expect(new Set(triggerCalls)).toEqual(new Set(['/api/triggers/team%20a/on%20push']))
    expect(screen.getByRole('heading', { name: 'on push' })).toBeInTheDocument()
  })

  it('shows each firing in order with its time, key and outcome', async () => {
    mockApiGet.mockResolvedValue(trig({
      name: 'nightly',
      recentFirings: [
        { time: '2026-11-26T03:00:00Z', key: 'k2', run: 'run-3' },
        { time: '2026-11-25T03:00:00Z', key: '', skipReason: 'ConcurrencyForbid' },
        { time: '2026-11-24T03:00:00Z', key: 'k0' },
      ],
    }))
    renderAt('/triggers/roundtable/nightly')
    const section = await screen.findByRole('region', { name: 'recent firings' })
    const rows = within(section).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(3)
    const cells = rows.map(r => within(r).getAllByRole('cell'))
    expect(cells.map(c => c[0].getAttribute('title'))).toEqual(['2026-11-26T03:00:00Z', '2026-11-25T03:00:00Z', '2026-11-24T03:00:00Z'])
    expect(cells.map(c => c[1].textContent)).toEqual(['k2', '—', 'k0'])
    expect(within(cells[0][2]).getByRole('link', { name: 'run-3' })).toHaveAttribute('href', '/chains?chain=run-3')
    expect(cells[1][2]).toHaveTextContent('Skipped: ConcurrencyForbid')
    expect(within(cells[1][2]).queryByRole('link')).toBeNull()
    // Neither a run nor a skip: a dash, no link.
    expect(cells[2][2].textContent).toBe('—')
    expect(within(cells[2][2]).queryByRole('link')).toBeNull()
  })

  it('says the trigger has not fired and has no runs in flight', async () => {
    mockApiGet.mockResolvedValue(trig({ name: 'nightly' }))
    renderAt('/triggers/roundtable/nightly')
    const firings = await screen.findByRole('region', { name: 'recent firings' })
    expect(firings).toHaveTextContent('This trigger has not fired yet.')
    expect(within(firings).queryByRole('table')).toBeNull()
    const active = screen.getByRole('region', { name: 'active runs' })
    expect(active).toHaveTextContent('Active runs (0)')
    expect(active).toHaveTextContent('No runs in flight.')
    expect(screen.queryByRole('region', { name: 'conditions' })).toBeNull()
  })

  it('shows source, concurrency limit, state and conditions', async () => {
    mockApiGet.mockResolvedValue(trig({
      name: 'nightly', concurrencyPolicy: 'Forbid', maxActive: 2, ready: 'false', activeRuns: ['a', 'b'],
      conditions: [{ type: 'Ready', status: 'False', reason: 'ChainMissing', message: 'chain nightly-scan not found' }],
    }))
    renderAt('/triggers/roundtable/nightly')
    const conditions = await screen.findByRole('region', { name: 'conditions' })
    expect(conditions).toHaveTextContent('Ready: False (ChainMissing) — chain nightly-scan not found')
    expect(screen.getByText('Forbid (max 2 active)')).toBeInTheDocument()
    expect(screen.getByText('Not ready')).toBeInTheDocument()
    expect(screen.getByText('(schedule)')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'active runs' })).toHaveTextContent('Active runs (2)')
  })

  it('shows an error banner when the trigger cannot be loaded', async () => {
    mockApiGet.mockImplementation((url: string) =>
      url?.startsWith('/api/triggers/') ? Promise.reject(new Error('not found')) : Promise.resolve([]))
    renderAt('/triggers/roundtable/gone')
    expect(await screen.findByText('Failed to load trigger: not found')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'recent firings' })).toBeNull()
  })
})

describe('TriggersPage ready state badge', () => {
  it.each([
    ['true', 'Ready', 'green'],
    ['false', 'Not ready', 'red'],
    ['unknown', 'Unknown', 'gray'],
  ] as const)('shows ready=%s as %s in the %s tone', async (ready, label, tone) => {
    mockApiGet.mockResolvedValue([trig({ name: 'x', ready })])
    render(<MemoryRouter><TriggersPage /></MemoryRouter>)
    const badge = await screen.findByText(label)
    expect(badge.className).toContain(toneClasses(tone))
  })
})

describe('TriggersPage table columns and cells', () => {
  it('shows the seven column headers in order', async () => {
    mockApiGet.mockResolvedValue(three)
    render(<MemoryRouter><TriggersPage /></MemoryRouter>)
    await screen.findAllByRole('row')
    const table = screen.getByRole('table', { name: 'Triggers' })
    expect(within(table).getAllByRole('columnheader').map(h => h.textContent)).toEqual([
      'Trigger', 'Source', 'Target', 'Last fired', 'Next scheduled', 'Active runs', 'State',
    ])
  })

  it('shows a dash for a missing last-fired or next-scheduled time', async () => {
    mockApiGet.mockResolvedValue([trig({ name: 'idle' })])
    render(<MemoryRouter><TriggersPage /></MemoryRouter>)
    const row = (await screen.findAllByRole('row')).slice(1)[0]
    const cells = within(row).getAllByRole('cell')
    expect(cells[3]).toHaveTextContent('—')
    expect(cells[4]).toHaveTextContent('—')
  })

  it('shows the relative time of a last firing', async () => {
    mockApiGet.mockResolvedValue([trig({ name: 'fired', lastFiredAt: new Date(Date.now() - 5 * 60_000).toISOString() })])
    render(<MemoryRouter><TriggersPage /></MemoryRouter>)
    const row = (await screen.findAllByRole('row')).slice(1)[0]
    expect(within(row).getAllByRole('cell')[3]).toHaveTextContent('5m ago')
  })

  it('links a knight target with no knight name to the fleet page with an empty knight', async () => {
    mockApiGet.mockResolvedValue([trig({ name: 'k', targetChain: '', targetKind: 'knight' })])
    render(<MemoryRouter><TriggersPage /></MemoryRouter>)
    const row = (await screen.findAllByRole('row')).slice(1)[0]
    expect(within(row).getByRole('link', { name: 'knight' })).toHaveAttribute('href', '/fleet?knight=')
  })

  it('shows the table badge only when the page is not filtered to one table', async () => {
    mockApiGet.mockResolvedValue([trig({ name: 'a', table: 'alpha' })])
    const { unmount } = render(<MemoryRouter><TriggersPage /></MemoryRouter>)
    expect(await screen.findByTestId('table-badge')).toHaveTextContent('alpha')
    unmount()
    mockApiGet.mockResolvedValue([trig({ name: 'a', table: 'alpha' })])
    render(<MemoryRouter initialEntries={['/triggers?table=alpha']}><TriggersPage /></MemoryRouter>)
    await screen.findAllByRole('row')
    expect(screen.queryByTestId('table-badge')).toBeNull()
  })

  it('hides the table badge by default in TriggersTable', () => {
    render(<MemoryRouter><TriggersTable triggers={[trig({ name: 'a', table: 'alpha' })]} /></MemoryRouter>)
    expect(screen.queryByTestId('table-badge')).toBeNull()
  })
})

describe('TriggersPage subtitle count', () => {
  const subtitle = 'What starts your chains: schedules, NATS subjects and webhooks'

  it('shows no count while the first load is pending', async () => {
    mockApiGet.mockImplementation(() => slow([]))
    render(<MemoryRouter><TriggersPage /></MemoryRouter>)
    const sub = await screen.findByText(/What starts your chains/)
    expect(sub.textContent).toBe(subtitle)
  })

  it('shows a zero count for an empty list', async () => {
    mockApiGet.mockResolvedValue([])
    render(<MemoryRouter><TriggersPage /></MemoryRouter>)
    await screen.findByTestId('list-empty')
    expect(screen.getByText(/What starts your chains/).textContent).toBe(`0 triggers · ${subtitle}`)
  })

  it('shows no count when the first load fails', async () => {
    mockApiGet.mockImplementation((url: string) => (url ? Promise.reject(new Error('boom')) : Promise.resolve([])))
    render(<MemoryRouter><TriggersPage /></MemoryRouter>)
    await screen.findByText(/Failed to load triggers: boom/)
    expect(screen.getByText(/What starts your chains/).textContent).toBe(subtitle)
  })

  it('keeps the count when a refresh fails after triggers loaded', async () => {
    mockApiGet.mockResolvedValue(three)
    render(<MemoryRouter><TriggersPage /></MemoryRouter>)
    await screen.findAllByRole('row')
    mockApiGet.mockImplementation((url: string) => (url ? Promise.reject(new Error('down')) : Promise.resolve([])))
    const before = mockApiGet.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))
    await waitFor(() => expect(mockApiGet.mock.calls.length).toBeGreaterThan(before))
    await screen.findByText(/Failed to load triggers: down/)
    expect(screen.getByText(/What starts your chains/).textContent).toBe(`3 triggers · ${subtitle}`)
  })
})

describe('TriggerDetail details', () => {
  const renderDetail = (t: Partial<Trigger>) => {
    mockApiGet.mockResolvedValue(trig({ name: 'nightly', ...t }))
    render(
      <MemoryRouter initialEntries={['/triggers/roundtable/nightly']}>
        <Routes><Route path="/triggers/:namespace/:name" element={<TriggerDetailPage />} /></Routes>
      </MemoryRouter>,
    )
  }

  it('shows Allow with no max when the trigger has no active limit', async () => {
    renderDetail({ concurrencyPolicy: 'Allow' })
    expect(await screen.findByText('Allow')).toBeInTheDocument()
    expect(screen.getByText('Allow').tagName).toBe('DD')
  })

  it('shows a dash for a missing last-fired or next-scheduled time', async () => {
    renderDetail({})
    await screen.findByRole('region', { name: 'recent firings' })
    expect(screen.getByText('Last fired').nextElementSibling).toHaveTextContent('—')
    expect(screen.getByText('Next scheduled').nextElementSibling).toHaveTextContent('—')
  })

  it('shows a condition with no reason or message as type and status only', async () => {
    renderDetail({ conditions: [{ type: 'Ready', status: 'True' }] })
    const conditions = await screen.findByRole('region', { name: 'conditions' })
    expect(within(conditions).getByRole('listitem').textContent).toBe('Ready: True')
  })

  it('names the recent firings columns', async () => {
    renderDetail({ recentFirings: [{ time: '2026-11-24T03:00:00Z', key: 'k0', run: 'run-9' }] })
    const table = await screen.findByRole('table', { name: 'Recent firings' })
    expect(within(table).getAllByRole('columnheader').map(h => h.textContent)).toEqual(['Time', 'Key', 'Outcome'])
  })
})

describe('TriggerDetailPage loading spinner', () => {
  const renderAt = () => render(
    <MemoryRouter initialEntries={['/triggers/roundtable/nightly']}>
      <Routes><Route path="/triggers/:namespace/:name" element={<TriggerDetailPage />} /></Routes>
    </MemoryRouter>,
  )

  it('shows the spinner while the first load is pending', () => {
    mockApiGet.mockImplementation(() => slow(null))
    renderAt()
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument()
  })

  it('shows no spinner once the trigger has loaded', async () => {
    mockApiGet.mockResolvedValue(three[0])
    renderAt()
    await screen.findByRole('region', { name: 'recent firings' })
    expect(screen.queryByRole('status', { name: 'Loading' })).toBeNull()
  })

  it('shows no spinner when the server returns no trigger', async () => {
    mockApiGet.mockResolvedValue(null)
    renderAt()
    await waitFor(() => expect(mockApiGet).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 0))
    expect(screen.queryByRole('status', { name: 'Loading' })).toBeNull()
  })

  it('keeps the trigger on screen without a spinner while a refresh is pending', async () => {
    mockApiGet.mockResolvedValue(three[0])
    renderAt()
    await screen.findByRole('region', { name: 'recent firings' })
    mockApiGet.mockImplementation(() => slow(null))
    const before = mockApiGet.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))
    await waitFor(() => expect(mockApiGet.mock.calls.length).toBeGreaterThan(before))
    expect(screen.queryByRole('status', { name: 'Loading' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'nightly' })).toBeInTheDocument()
  })

  it('shows no spinner next to the error when a retry after a failed load is pending', async () => {
    mockApiGet.mockImplementation(() => Promise.reject(new Error('gone')))
    renderAt()
    await screen.findByText('Failed to load trigger: gone')
    mockApiGet.mockImplementation(() => slow(null))
    const before = mockApiGet.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))
    await waitFor(() => expect(mockApiGet.mock.calls.length).toBeGreaterThan(before))
    expect(screen.queryByRole('status', { name: 'Loading' })).toBeNull()
    expect(screen.getByText('Failed to load trigger: gone')).toBeInTheDocument()
  })
})
