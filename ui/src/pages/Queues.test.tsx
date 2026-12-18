import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueuesPage, QueuesTable } from './Queues'
import { apiGet } from '../lib/api'
import type { KnightQueue, KnightQueueHistory, QueueSample } from '../lib/queues'

vi.mock('../lib/api', () => ({ apiGet: vi.fn() }))

function queue(over: Partial<KnightQueue> = {}): KnightQueue {
  return {
    knight: 'galahad', stream: 'fleet_a_tasks', consumer: 'galahad-consumer', consumerFound: true,
    pending: 0, ackPending: 0, redelivered: 0, waiting: 2,
    delivered: { consumerSeq: 0, streamSeq: 0 }, ackFloor: { consumerSeq: 0, streamSeq: 0 },
    oldestWaitSeconds: 0, concurrency: 2, replicas: 1, readyReplicas: 1, freeSlots: 2,
    ...over,
  }
}

function sample(t: string, over: Partial<QueueSample> = {}): QueueSample {
  return { t, pending: 0, ackPending: 0, redelivered: 0, waiting: 0, replicas: 1, readyReplicas: 1, maxReplicas: 3, ...over }
}

function history(over: Partial<KnightQueueHistory> = {}): KnightQueueHistory {
  return {
    knight: 'galahad', intervalSeconds: 15, retentionSeconds: 21600,
    samples: [
      sample('2026-11-24T10:00:00Z', { pending: 8, ackPending: 2 }),
      sample('2026-11-24T10:00:15Z', { pending: 8, ackPending: 2 }),
      sample('2026-11-24T10:00:30Z', { pending: 4, ackPending: 4, replicas: 2, readyReplicas: 2 }),
    ],
    events: [{ t: '2026-11-24T10:00:20Z', direction: 'up', from: 1, to: 2, reason: 'scaled on consumer lag', source: 'hpa', k8sReason: 'SuccessfulRescale' }],
    ...over,
  }
}

const mockApiGet = vi.mocked(apiGet)

function mockApi(queues: KnightQueue[] | Error, hist: KnightQueueHistory[] | Error) {
  mockApiGet.mockImplementation((url: string) => {
    const v = url.startsWith('/api/queues/history') ? hist : url.startsWith('/api/queues') ? queues : new Error('unexpected ' + url)
    return v instanceof Error ? Promise.reject(v) : Promise.resolve(v)
  })
}

describe('QueuesPage', () => {
  beforeEach(() => { mockApiGet.mockReset() })

  it('does not claim zero pending while loading', () => {
    mockApiGet.mockImplementation(() => new Promise(() => {}))
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    expect(screen.getByText(/… pending · … in flight/)).toBeInTheDocument()
    expect(screen.queryByText(/0 pending/)).toBeNull()
  })

  it('leaves knights with no consumer out of the pending and in-flight totals', async () => {
    mockApi([
      queue({ knight: 'a', pending: 3, ackPending: 1 }),
      queue({ knight: 'b', pending: 4, ackPending: 2 }),
      queue({ knight: 'c', pending: 100, ackPending: 50, consumerFound: false }),
    ], [])
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    expect(await screen.findByText(/per knight · 7 pending · 3 in flight/)).toBeInTheDocument()
  })

  it('shows an empty state when there are no knights', async () => {
    mockApi([], [])
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    expect(await screen.findByText('No knight queues found.')).toBeInTheDocument()
    expect(mockApiGet).toHaveBeenCalledWith('/api/queues', expect.anything())
    expect(mockApiGet).toHaveBeenCalledWith('/api/queues/history?since=1h', expect.anything())
  })

  it('shows a backlog: 8 pending, oldest wait and the scale-up in the sparkline', async () => {
    mockApi(
      [queue({ pending: 8, ackPending: 2, freeSlots: 0, oldestWaitSeconds: 420 })],
      [history()],
    )
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    const row = await screen.findByTestId('queue-row-galahad')
    const cells = within(row).getAllByRole('cell')
    expect(cells[1]).toHaveTextContent('8')
    expect(cells[2]).toHaveTextContent('2')
    expect(cells[4]).toHaveTextContent('7m')
    expect(cells[5]).toHaveTextContent('0 / 2')
    expect(cells[6]).toHaveTextContent('1 / 3')
    expect(within(row).getByTestId('warning-oldest-wait')).toHaveTextContent('Waiting 7m')
    expect(within(row).queryByTestId('warning-saturated')).toBeNull()
    const events = within(row).getAllByTestId('scale-event')
    expect(events).toHaveLength(1)
    expect(events[0].textContent).toContain('1 → 2 replicas (hpa): scaled on consumer lag')
  })

  it('names the table and scopes its headers', async () => {
    mockApi([queue()], [history()])
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    const table = await screen.findByRole('table', { name: 'Queues' })
    for (const th of within(table).getAllByRole('columnheader')) expect(th).toHaveAttribute('scope', 'col')
  })

  it('shows ack-pending-only work without warnings', async () => {
    mockApi([queue({ ackPending: 2, freeSlots: 0, oldestWaitSeconds: 30 })], [history()])
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    const row = await screen.findByTestId('queue-row-galahad')
    const cells = within(row).getAllByRole('cell')
    expect(cells[1]).toHaveTextContent('0')
    expect(cells[2]).toHaveTextContent('2')
    expect(cells[4]).toHaveTextContent('30s')
    expect(within(row).queryByTestId(/^warning-/)).toBeNull()
  })

  it('still renders the table when history is unavailable', async () => {
    mockApi([queue({ pending: 1 })], new Error('Queue history not available'))
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    expect(await screen.findByTestId('queue-row-galahad')).toHaveTextContent('No history')
    await waitFor(() => expect(screen.getByText(/Scaling history unavailable/)).toBeInTheDocument())
  })

  it('shows an error banner when queues fail to load', async () => {
    mockApi(new Error('JetStream not available'), [])
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    expect(await screen.findByText(/Failed to load queues: JetStream not available/)).toBeInTheDocument()
  })
})

describe('QueuesTable', () => {
  it('flags a knight at max replicas with no free slots', () => {
    render(<QueuesTable queues={[queue({ pending: 5, freeSlots: 0, replicas: 3, readyReplicas: 3, ackPending: 6 })]} history={[history()]} />)
    expect(screen.getByTestId('warning-saturated')).toHaveTextContent('At max replicas')
  })

  it('marks knights without a consumer and with errors', () => {
    render(<QueuesTable
      queues={[queue({ consumerFound: false }), queue({ knight: 'kay', consumer: 'kay-consumer', error: 'consumer lookup failed' })]}
      history={[]}
    />)
    expect(screen.getByText('No consumer yet')).toBeInTheDocument()
    expect(screen.getByText('consumer lookup failed')).toBeInTheDocument()
  })

  it('links to Grafana only for http(s) URLs', () => {
    const { rerender } = render(<QueuesTable queues={[queue()]} history={[history({ grafanaUrl: 'https://grafana.example/d/queues?var-knight=galahad' })]} />)
    expect(screen.getByRole('link', { name: /Grafana/ })).toHaveAttribute('href', 'https://grafana.example/d/queues?var-knight=galahad')
    rerender(<QueuesTable queues={[queue()]} history={[history({ grafanaUrl: 'javascript:alert(1)' })]} />)
    expect(screen.queryByRole('link', { name: /Grafana/ })).toBeNull()
  })
})

describe('QueuesPage table filter', () => {
  it('asks for one table and shows only its knights', async () => {
    const all = [queue({ knight: 'galahad', table: 'personal' }), queue({ knight: 'rt-ui', table: 'roundtable-dev' })]
    mockApiGet.mockImplementation((url: string) => {
      if (url.startsWith('/api/queues/history')) return Promise.resolve([])
      const t = new URL(url, 'http://x').searchParams.get('table')
      return Promise.resolve(all.filter((q) => !t || q.table === t))
    })
    render(<MemoryRouter initialEntries={['/queues?table=personal']}><QueuesPage /></MemoryRouter>)
    expect(await screen.findByTestId('queue-row-galahad')).toBeInTheDocument()
    expect(screen.queryByTestId('queue-row-rt-ui')).toBeNull()
    expect(mockApiGet).toHaveBeenCalledWith('/api/queues?table=personal', expect.anything())
    expect(screen.queryByTestId('table-badge')).toBeNull()
  })

  it('badges each row with its table when all tables are shown', async () => {
    mockApi([queue({ knight: 'galahad', table: 'personal' }), queue({ knight: 'rt-ui', table: 'roundtable-dev' })], [])
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    await screen.findByTestId('queue-row-rt-ui')
    expect(screen.getAllByTestId('table-badge').map((b) => b.textContent)).toEqual(['personal', 'roundtable-dev'])
  })
})

describe('QueuesPage history ranges (#755)', () => {
  beforeEach(() => { mockApiGet.mockReset() })

  const index = {
    configured: true,
    queries: ['queue-pending', 'queue-ack-pending', 'queue-redelivered', 'knight-replicas', 'knight-ready-replicas']
      .map((name) => ({ name, description: '', unit: 'count', available: true })),
    limits: { maxRangeSeconds: 90 * 86400, minStepSeconds: 15, maxStepSeconds: 604800, maxPoints: 1000 },
  }
  const series = (query: string, vals: number[]) => ({
    query, unit: 'count', start: 0, end: 0, step: 3600,
    series: [{ labels: { knight: 'galahad' }, points: vals.map((v, i) => ({ t: 1_700_000_000 + i * 900, v })) }],
  })

  function mockWithHistory(indexResult: unknown) {
    mockApiGet.mockImplementation((url: string) => {
      if (url === '/api/history') return indexResult instanceof Error ? Promise.reject(indexResult) : Promise.resolve(indexResult)
      if (url.startsWith('/api/history/')) {
        const q = url.slice('/api/history/'.length).split('?')[0]
        return Promise.resolve(series(q, q === 'knight-replicas' ? [1, 1, 2, 2] : [3, 4, 5, 6]))
      }
      if (url.startsWith('/api/queues/history')) return Promise.resolve([])
      return Promise.resolve([queue()])
    })
  }

  it('offers only the ring ranges when history is not configured', async () => {
    mockWithHistory(new Error('503'))
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    await screen.findByTestId('queue-row-galahad')
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['1 hour', '6 hours'])
    expect(mockApiGet.mock.calls.some(([u]) => String(u).startsWith('/api/history/'))).toBe(false)
  })

  it('draws a 24 hour range from Prometheus with derived scale events', async () => {
    mockWithHistory(index)
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    const radio = await screen.findByRole('radio', { name: '24 hours' })
    expect(screen.getByRole('radio', { name: '1 hour' })).toBeInTheDocument()
    radio.click()
    await waitFor(() => expect(screen.getAllByTestId('scale-event')).toHaveLength(1))
    expect(screen.getByTestId('scale-event').querySelector('title')?.textContent).toMatch(/derived/)
    expect(screen.getByText('Last 24 hours')).toBeInTheDocument()
    expect(mockApiGet.mock.calls.some(([u]) => String(u).startsWith('/api/history/queue-pending'))).toBe(true)
  })
})

describe('QueuesTable cells (#884)', () => {
  it('labels every column and right-aligns the numeric ones', () => {
    render(<QueuesTable queues={[queue()]} history={[]} />)
    const heads = screen.getAllByRole('columnheader')
    expect(heads.map((h) => h.textContent)).toEqual(['Knight', 'Pending', 'Ack pending', 'Redelivered', 'Oldest wait', 'Free slots', 'Replicas', 'Last hour'])
    expect(heads.map((h) => h.className.includes('text-right'))).toEqual([false, true, true, true, true, true, true, false])
  })

  it('uses the given history header', () => {
    render(<QueuesTable queues={[queue()]} history={[]} historyHeader="Last 24 hours" />)
    expect(screen.getByRole('columnheader', { name: 'Last 24 hours' })).toBeInTheDocument()
  })

  it('shows the table badge only when asked to', () => {
    const { rerender } = render(<QueuesTable queues={[queue({ table: 'personal' })]} history={[]} />)
    expect(screen.queryByTestId('table-badge')).toBeNull()
    rerender(<QueuesTable queues={[queue({ table: 'personal' })]} history={[]} showTable />)
    expect(screen.getByTestId('table-badge')).toHaveTextContent('personal')
  })

  it('shows capacity, replicas and the max replica count from history', () => {
    render(<QueuesTable queues={[queue({ concurrency: 2, readyReplicas: 3, replicas: 4, freeSlots: 5, redelivered: 7, oldestPendingAt: '2026-11-24T10:00:00Z' })]} history={[history()]} />)
    const cells = within(screen.getByTestId('queue-row-galahad')).getAllByRole('cell')
    expect(cells[3]).toHaveTextContent('7')
    expect(cells[5]).toHaveTextContent('5 / 6')
    expect(cells[6]).toHaveTextContent('4 / 3')
    expect(cells[6]).toHaveAttribute('title', '3 ready of 4')
    expect(cells[4]).toHaveAttribute('title', '2026-11-24T10:00:00Z')
  })

  it('shows a dash for the max replicas when there is no history', () => {
    render(<QueuesTable queues={[queue({ replicas: 1 })]} history={[]} />)
    expect(within(screen.getByTestId('queue-row-galahad')).getAllByRole('cell')[6]).toHaveTextContent('1 / —')
  })

  it.each([
    ['no consumer', { consumerFound: false, pending: 9, ackPending: 9, redelivered: 9, oldestWaitSeconds: 600 }],
    ['an error', { error: 'boom', pending: 9, ackPending: 9, redelivered: 9, oldestWaitSeconds: 600 }],
  ])('shows dashes instead of counts for a queue with %s', (_n, over) => {
    render(<QueuesTable queues={[queue(over)]} history={[]} />)
    const cells = within(screen.getByTestId('queue-row-galahad')).getAllByRole('cell')
    for (const i of [1, 2, 3, 4]) expect(cells[i].textContent).toBe('—')
    expect(within(screen.getByTestId('queue-row-galahad')).queryByTestId(/^warning-/)).toBeNull()
  })

  it('shows counts for a healthy queue', () => {
    render(<QueuesTable queues={[queue({ pending: 3, ackPending: 4, redelivered: 5, oldestWaitSeconds: 45 })]} history={[]} />)
    const cells = within(screen.getByTestId('queue-row-galahad')).getAllByRole('cell')
    expect(cells.slice(1, 5).map((c) => c.textContent)).toEqual(['3', '4', '5', '45s'])
  })

  it('shows only the error, not "No consumer yet", when both apply', () => {
    render(<QueuesTable queues={[queue({ consumerFound: false, error: 'lookup failed' })]} history={[]} />)
    expect(screen.getByText('lookup failed')).toBeInTheDocument()
    expect(screen.queryByText('No consumer yet')).toBeNull()
  })

  it('shows neither error nor notice for a healthy queue, and no warning container', () => {
    render(<QueuesTable queues={[queue()]} history={[]} />)
    const row = screen.getByTestId('queue-row-galahad')
    expect(row.querySelector('.text-red-400')).toBeNull()
    expect(within(row).queryByText('No consumer yet')).toBeNull()
    expect(row.querySelector('.flex-wrap')).toBeNull()
  })

  it('shows a clock for a long wait and an alert icon for saturation, in different colours', () => {
    render(<QueuesTable queues={[queue({ pending: 5, freeSlots: 0, replicas: 3, oldestWaitSeconds: 900 })]} history={[history()]} />)
    const wait = screen.getByTestId('warning-oldest-wait')
    const sat = screen.getByTestId('warning-saturated')
    expect(wait.querySelector('svg')?.getAttribute('class')).toMatch(/clock/)
    expect(sat.querySelector('svg')?.getAttribute('class')).toMatch(/triangle-alert|alert-triangle/)
    expect(wait.className).toMatch(/amber/)
    expect(sat.className).toMatch(/red/)
    expect(sat).toHaveAttribute('title', '5 pending, no free slots and 3/3 replicas')
  })
})

describe('QueuesPage subtitle, banners and refresh (#884)', () => {
  beforeEach(() => { mockApiGet.mockReset() })

  it('reports zero totals, not placeholders, once an empty list has loaded', async () => {
    mockApi([], [])
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    expect(await screen.findByText(/per knight · 0 pending · 0 in flight · oldest —/)).toBeInTheDocument()
  })

  it('shows dashes in the subtitle when the queues failed to load', async () => {
    mockApi(new Error('JetStream not available'), [])
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    expect(await screen.findByText(/per knight · — pending · — in flight/)).toBeInTheDocument()
  })

  it('keeps the totals when a refresh fails after queues loaded', async () => {
    let calls = 0
    mockApiGet.mockImplementation((url: string) => {
      if (url.startsWith('/api/queues/history')) return Promise.resolve([])
      calls++
      return calls === 1 ? Promise.resolve([queue({ pending: 3 })]) : Promise.reject(new Error('later failure'))
    })
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    await screen.findByText(/3 pending/)
    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))
    await waitFor(() => expect(calls).toBeGreaterThanOrEqual(2))
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.getByText(/per knight · 3 pending/)).toBeInTheDocument()
  })

  it('shows the longest wait across knights in the subtitle', async () => {
    mockApi([queue({ knight: 'a', oldestWaitSeconds: 60 }), queue({ knight: 'b', oldestWaitSeconds: 420 }), queue({ knight: 'c', oldestWaitSeconds: 0 })], [])
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    expect(await screen.findByText(/oldest 7m/)).toBeInTheDocument()
  })

  it('shows no oldest wait when nobody is waiting', async () => {
    mockApi([queue({ oldestWaitSeconds: 0 })], [])
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    expect(await screen.findByText(/oldest —$/)).toBeInTheDocument()
  })

  it('refetches queues and history when Refresh is clicked', async () => {
    mockApi([queue()], [history()])
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    await screen.findByTestId('queue-row-galahad')
    const count = (p: string) => mockApiGet.mock.calls.filter(([u]) => u === p).length
    const q0 = count('/api/queues')
    const h0 = count('/api/queues/history?since=1h')
    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))
    await waitFor(() => expect(count('/api/queues')).toBe(q0 + 1))
    await waitFor(() => expect(count('/api/queues/history?since=1h')).toBe(h0 + 1))
  })

  it('hides the history notice when history loaded, and when the queues failed too', async () => {
    mockApi([queue()], [history()])
    const first = render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    await screen.findByTestId('queue-row-galahad')
    expect(screen.queryByText(/Scaling history unavailable/)).toBeNull()
    expect(screen.queryByText(/Long-range history unavailable/)).toBeNull()
    first.unmount()
    mockApi(new Error('queues down'), new Error('history down'))
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    await screen.findByText(/Failed to load queues/)
    await waitFor(() => expect(mockApiGet.mock.calls.some(([u]) => String(u).startsWith('/api/queues/history'))).toBe(true))
    expect(screen.queryByText(/Scaling history unavailable/)).toBeNull()
  })

  it('names the history range in the column header and offers a picker only with more than one range', async () => {
    mockApi([queue()], [])
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    await screen.findByTestId('queue-row-galahad')
    expect(screen.getByRole('columnheader', { name: 'Last hour' })).toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'History range' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: '1 hour' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('radio', { name: '6 hours' }))
    expect(await screen.findByRole('columnheader', { name: 'Last 6 hours' })).toBeInTheDocument()
    await waitFor(() => expect(mockApiGet).toHaveBeenCalledWith('/api/queues/history?since=6h', expect.anything()))
  })

  it('explains the in-memory history in the footnote when Prometheus is not listed', async () => {
    mockApi([queue()], [])
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    await screen.findByTestId('queue-row-galahad')
    expect(screen.getByText(/History is sampled every 15 s and kept in memory for 6 h\./)).toBeInTheDocument()
    expect(screen.queryByText(/come from Prometheus/)).toBeNull()
  })
})

describe('QueuesPage range sources (#884)', () => {
  beforeEach(() => { mockApiGet.mockReset() })

  const NAMES = ['queue-pending', 'queue-ack-pending', 'queue-redelivered', 'knight-replicas', 'knight-ready-replicas']
  const limits = { maxRangeSeconds: 90 * 86400, minStepSeconds: 15, maxStepSeconds: 604800, maxPoints: 1000 }
  const listed = { configured: true, queries: NAMES.map((name) => ({ name, description: '', unit: 'count', available: true })), limits }
  const unlisted = { configured: true, queries: [], limits }
  const series = (query: string, vals: number[]) => ({
    query, unit: 'count', start: 0, end: 0, step: 3600,
    series: [{ labels: { knight: 'galahad' }, points: vals.map((v, i) => ({ t: 1_700_000_000 + i * 900, v })) }],
  })

  // Ring that reaches back `hours` hours from now.
  function ringBack(hours: number): KnightQueueHistory[] {
    const now = Date.now()
    return [history({ samples: [sample(new Date(now - hours * 3600_000).toISOString()), sample(new Date(now).toISOString())], events: [] })]
  }

  function setup(opts: { index?: unknown; ring?: KnightQueueHistory[] | Error | 'pending'; queues?: KnightQueue[]; fail?: string[] }) {
    mockApiGet.mockImplementation((url: string) => {
      if (url === '/api/history') return Promise.resolve(opts.index ?? listed)
      if (url.startsWith('/api/history/')) {
        const q = url.slice('/api/history/'.length).split('?')[0]
        if (opts.fail?.includes(q)) return Promise.reject(new Error(`${q} broke`))
        return Promise.resolve(series(q, q === 'knight-replicas' ? [1, 1, 2, 2] : [3, 4, 5, 6]))
      }
      if (url.startsWith('/api/queues/history')) {
        if (opts.ring === 'pending') return new Promise(() => {})
        const r = opts.ring ?? []
        return r instanceof Error ? Promise.reject(r) : Promise.resolve(r)
      }
      return Promise.resolve(opts.queues ?? [queue()])
    })
  }
  const promCalls = () => mockApiGet.mock.calls.map(([u]) => String(u)).filter((u) => u.startsWith('/api/history/'))
  const choose = async (name: string) => {
    fireEvent.click(await screen.findByRole('radio', { name }))
  }

  it('reads one hour from the ring without Prometheus when the ring covers it', async () => {
    setup({ ring: ringBack(2) })
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    await screen.findByTestId('queue-row-galahad')
    await screen.findByRole('radio', { name: '24 hours' })
    await waitFor(() => expect(mockApiGet).toHaveBeenCalledWith('/api/queues/history?since=1h', expect.anything()))
    await new Promise((r) => setTimeout(r, 50))
    expect(promCalls()).toEqual([])
  })

  it('reads six hours from the ring when it reaches back far enough, and asks the ring for since=6h', async () => {
    setup({ ring: ringBack(7) })
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    await choose('6 hours')
    await waitFor(() => expect(mockApiGet).toHaveBeenCalledWith('/api/queues/history?since=6h', expect.anything()))
    await new Promise((r) => setTimeout(r, 50))
    expect(promCalls()).toEqual([])
  })

  it('does not ask Prometheus before the ring has answered', async () => {
    setup({ ring: 'pending' })
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    await screen.findByRole('radio', { name: '24 hours' })
    await new Promise((r) => setTimeout(r, 50))
    expect(promCalls()).toEqual([])
  })

  it('asks Prometheus for the five series when the ring does not reach back over the range, with the short window step', async () => {
    setup({ ring: [] })
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    await waitFor(() => expect(promCalls().length).toBe(5))
    const calls = promCalls()
    expect(calls.map((u) => decodeURIComponent(u.slice('/api/history/'.length).split('?')[0])).sort()).toEqual([...NAMES].sort())
    for (const u of calls) {
      const p = new URL(u, 'http://x').searchParams
      expect(p.get('step')).toBe('60')
      expect(p.has('table')).toBe(false)
    }
  })

  it('uses 5 minute steps for six hours and the long window for 24 hours', async () => {
    setup({ ring: [] })
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    await choose('6 hours')
    await waitFor(() => expect(promCalls().some((u) => u.includes('step=300'))).toBe(true))
    await choose('24 hours')
    await waitFor(() => expect(promCalls().some((u) => u.includes('step=900'))).toBe(true))
  })

  it('asks Prometheus for a range longer than the ring without waiting for the ring', async () => {
    setup({ ring: 'pending' })
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    await choose('24 hours')
    await waitFor(() => expect(promCalls().length).toBe(5))
  })

  it('asks Prometheus when the ring fails', async () => {
    setup({ ring: new Error('ring down') })
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    await waitFor(() => expect(promCalls().length).toBe(5))
    expect(screen.getByText(/Scaling history unavailable/)).toBeInTheDocument()
  })

  it('scopes the Prometheus queries to the selected table', async () => {
    setup({ ring: [] })
    render(<MemoryRouter initialEntries={['/queues?table=personal']}><QueuesPage /></MemoryRouter>)
    await waitFor(() => expect(promCalls().length).toBe(5))
    for (const u of promCalls()) expect(new URL(u, 'http://x').searchParams.get('table')).toBe('personal')
  })

  it('does not ask Prometheus when the index does not list the queue queries', async () => {
    setup({ index: unlisted, ring: [] })
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    await screen.findByTestId('queue-row-galahad')
    await waitFor(() => expect(mockApiGet).toHaveBeenCalledWith('/api/queues/history?since=1h', expect.anything()))
    await new Promise((r) => setTimeout(r, 50))
    expect(promCalls()).toEqual([])
    expect(screen.queryByRole('radio', { name: '24 hours' })).toBeNull()
  })

  it('asks the ring without since for ranges longer than its window', async () => {
    setup({ ring: [] })
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    await choose('24 hours')
    await waitFor(() => expect(mockApiGet).toHaveBeenCalledWith('/api/queues/history', expect.anything()))
  })

  it.each([['queue-pending'], ['knight-replicas']])('says long-range history is unavailable when %s fails', async (name) => {
    setup({ ring: [], fail: [name] })
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    expect(await screen.findByText(new RegExp(`Long-range history unavailable.*${name} broke`))).toBeInTheDocument()
  })

  it('does not show the long-range notice when the queues failed to load', async () => {
    mockApiGet.mockImplementation((url: string) => {
      if (url === '/api/history') return Promise.resolve(listed)
      if (url.startsWith('/api/history/')) return Promise.reject(new Error('prom broke'))
      if (url.startsWith('/api/queues/history')) return Promise.resolve([])
      return Promise.reject(new Error('queues down'))
    })
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    await screen.findByText(/Failed to load queues/)
    await waitFor(() => expect(promCalls().length).toBeGreaterThan(0))
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByText(/Long-range history unavailable/)).toBeNull()
  })

  it('keeps the ring history when the replica series is missing', async () => {
    const now = Date.now()
    const ring = [history({
      samples: [sample(new Date(now - 600_000).toISOString()), sample(new Date(now).toISOString())],
      events: [{ t: new Date(now - 300_000).toISOString(), direction: 'up', from: 1, to: 2, reason: 'ring event', source: 'hpa' }],
    })]
    setup({ ring, fail: ['knight-replicas'] })
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    await screen.findByText(/Long-range history unavailable/)
    const row = await screen.findByTestId('queue-row-galahad')
    expect(row).not.toHaveTextContent('No history')
    expect(within(row).getAllByTestId('scale-event')).toHaveLength(1)
  })

  it('explains Prometheus ranges in the footnote when they are listed', async () => {
    setup({ ring: ringBack(2) })
    render(<MemoryRouter><QueuesPage /></MemoryRouter>)
    expect(await screen.findByText(/Ranges up to 6 h come from the API's in-memory samples/)).toBeInTheDocument()
    expect(screen.queryByText(/kept in memory for 6 h/)).toBeNull()
  })
})
