import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { TriggersPage, TriggerDetailPage } from './Triggers'
import { apiGet } from '../lib/api'
import type { Trigger } from '../lib/triggers'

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
