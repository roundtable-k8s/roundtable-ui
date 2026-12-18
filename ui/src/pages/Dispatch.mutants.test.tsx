import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { DispatchPage } from './Dispatch'
import type { NatsEvent } from '../hooks/useWebSocket'
import { resetPolledStore } from '../lib/polledStore'

const KEY = 'roundtable.dispatch.recent.v1'
const tables = [
  { name: 'fleet-a', prefix: 'fleet-a' },
  { name: 'roundtable-dev', prefix: 'rt-dev' },
]
const knights = [
  { name: 'galahad', domain: 'security', natsPrefix: 'fleet-a' },
  { name: 'rt-ui', domain: 'ui', natsPrefix: 'rt-dev', namespace: 'team-b' },
]

const apiPost = vi.fn()
const apiGet = vi.fn()
const addToast = vi.fn()
vi.mock('../lib/api', () => ({
  apiGet: (...args: unknown[]) => apiGet(...args),
  apiPost: (...args: unknown[]) => apiPost(...args),
}))
let fleet = knights
let fleetError: string | null = null
let events: NatsEvent[] = []
vi.mock('../hooks/useFleet', () => ({ useFleet: () => ({ knights: fleet, error: fleetError }) }))
vi.mock('../hooks/useWebSocket', () => ({ useWebSocket: () => ({ events }) }))
vi.mock('../components/Toast', () => ({ useToast: () => ({ addToast }) }))

const NEVER = new Promise(() => {})
/** Gateway answers per task id; '/api/tables' answers the table list. */
function gateway(byId: Record<string, unknown> = {}) {
  apiGet.mockImplementation((url: string) => {
    if (url === '/api/tables') return Promise.resolve({ tables })
    const id = decodeURIComponent(url.replace('/api/tasks/dispatch/', ''))
    const rec = byId[id]
    if (rec instanceof Error) return Promise.reject(rec)
    return rec === undefined ? NEVER : Promise.resolve(rec)
  })
}

beforeEach(() => {
  resetPolledStore()
  fleet = knights
  fleetError = null
  events = []
  sessionStorage.clear()
  apiPost.mockReset()
  apiGet.mockReset()
  addToast.mockReset()
  gateway()
  apiPost.mockResolvedValue({ taskId: 'new-1', status: 'pending' })
})
afterEach(() => { vi.useRealTimers() })

const ui = (path = '/') => <MemoryRouter initialEntries={[path]}><DispatchPage /></MemoryRouter>
const stored = (items: unknown) => sessionStorage.setItem(KEY, typeof items === 'string' ? items : JSON.stringify(items))
const savedList = () => JSON.parse(sessionStorage.getItem(KEY) ?? 'null')
const done = (id: string, extra: Record<string, unknown> = {}) =>
  ({ taskId: id, knight: 'rt-ui', table: 'dev', task: `task ${id}`, status: 'succeeded', timestamp: '2026-11-24T10:00:00Z', ...extra })
/** Lets the poller run: fake timers, so the 2 s poll interval costs no real time. */
const tick = (ms = 3000) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const statuses = () => screen.queryAllByTestId('dispatch-status').map((s) => s.textContent)

describe('Dispatch: restoring dispatched tasks from sessionStorage', () => {
  it('keeps only well-formed entries and normalises the missing or mistyped fields', () => {
    stored([
      null,
      { taskId: 5, knight: 'rt-ui' },
      { taskId: 'no-knight' },
      { taskId: 'k-num', knight: 7 },
      { taskId: 'full', knight: 'galahad', table: 'fleet-a', task: 'scan', status: 'succeeded', timestamp: '2026-11-24T10:00:00Z' },
      { taskId: 'bad-types', knight: 'rt-ui', table: 1, task: 2, status: 3, timestamp: 4 },
    ])
    render(ui('/?table=fleet-a'))
    // the page writes back what it restored
    expect(savedList()).toEqual([
      { taskId: 'full', knight: 'galahad', table: 'fleet-a', task: 'scan', status: 'succeeded', timestamp: '2026-11-24T10:00:00Z' },
      { taskId: 'bad-types', knight: 'rt-ui', table: '', task: '', status: 'pending', timestamp: '' },
    ])
    expect(screen.getByText('scan')).toBeInTheDocument()
    expect(screen.getByText('full')).toBeInTheDocument()
    expect(statuses()).toEqual(['succeeded', 'pending'])
    expect(screen.getAllByTestId('table-badge').map((b) => b.textContent)).toEqual(['fleet-a'])
  })

  it('restores at most 20 entries, newest first', () => {
    stored(Array.from({ length: 25 }, (_, i) => done(`t${i}`)))
    render(ui())
    expect(statuses()).toHaveLength(20)
    expect(savedList().map((r: { taskId: string }) => r.taskId)).toEqual(Array.from({ length: 20 }, (_, i) => `t${i}`))
  })

  it.each([['invalid JSON', '{not json'], ['a JSON object', '{"taskId":"a","knight":"b"}'], ['a JSON string', '"x"']])(
    'starts empty when the stored value is %s', (_n, raw) => {
      stored(raw)
      render(ui())
      expect(screen.getByText('No quests dispatched yet. Send one above!')).toBeInTheDocument()
      expect(statuses()).toEqual([])
    })

  it('starts empty without a stored value', () => {
    render(ui())
    expect(screen.getByText('No quests dispatched yet. Send one above!')).toBeInTheDocument()
  })

  it('saves only the slim fields, capped at 20 entries', async () => {
    stored(Array.from({ length: 20 }, (_, i) => done(`t${i}`)))
    apiPost.mockResolvedValue({ taskId: 'fresh', status: 'pending', output: 'big output', model: 'opus' })
    render(ui())
    await userEvent.type(screen.getByLabelText('Quest'), 'go{Enter}')
    await screen.findByText('fresh')
    await waitFor(() => expect(savedList()[0].taskId).toBe('fresh'))
    const list = savedList()
    expect(list).toHaveLength(20)
    expect(list[19].taskId).toBe('t18')
    expect(Object.keys(list[0]).sort()).toEqual(['knight', 'status', 'table', 'task', 'taskId', 'timestamp'])
  })

  it('polls only the entry it was asked about and ends the poll of finished ones', async () => {
    stored([done('a', { status: 'pending' }), done('b', { status: 'pending' }), done('c')])
    gateway({ a: { taskId: 'a', status: 'succeeded', output: 'out-a' } })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    render(ui())
    await tick()
    expect(statuses()).toEqual(['succeeded', 'pending', 'succeeded'])
    expect(screen.getAllByTestId('dispatch-output').map((o) => o.textContent)).toEqual(['out-a'])
    const polled = apiGet.mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith('/api/tasks/dispatch/'))
    expect(polled).not.toContain('/api/tasks/dispatch/c')
  })

  it('marks only the task that kept failing as unavailable', async () => {
    stored([done('bad', { status: 'pending' }), done('ok', { status: 'pending' })])
    gateway({ bad: new Error('404'), ok: { taskId: 'ok', status: 'succeeded' } })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    render(ui())
    await act(async () => { await vi.advanceTimersByTimeAsync(10_500) })
    expect(statuses()).toEqual(['status unavailable', 'succeeded'])
  })
})

describe('Dispatch: merging a gateway record into a task', () => {
  const merge = async (row: Record<string, unknown>, record: Record<string, unknown>, path = '/?table=zzz') => {
    stored([{ taskId: 'x1', knight: 'rt-ui', table: '', task: 'job', status: 'pending', timestamp: '', ...row }])
    gateway({ x1: record })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    render(ui(path))
    await tick()
    expect(statuses()[0]).not.toBe('pending')
  }

  it('takes the record\'s id, table and status over the stored ones', async () => {
    await merge({ table: 'old-table' }, { taskId: 'x1', roundTable: 'new-table', status: 'failed', error: 'boom' })
    expect(screen.getByTestId('table-badge')).toHaveTextContent('new-table')
    expect(statuses()).toEqual(['failed'])
    expect(screen.getByText('boom')).toBeInTheDocument()
  })

  it('keeps the stored id and table when the record leaves them empty', async () => {
    await merge({ table: 'old-table' }, { taskId: '', status: 'succeeded', traceId: '' })
    expect(screen.getByText('x1')).toBeInTheDocument()
    expect(screen.getByTestId('table-badge')).toHaveTextContent('old-table')
  })

  it('shows a record that carries billing as a notional cost', async () => {
    await merge({}, { taskId: 'x1', status: 'succeeded', cost: 1.5, billing: 'subscription' })
    expect(screen.getByTestId('dispatch-usage')).toHaveTextContent('notional')
  })

  it('shows a cost without billing as a real one', async () => {
    await merge({}, { taskId: 'x1', status: 'succeeded', cost: 0, billing: 'api' })
    expect(screen.getByTestId('dispatch-usage')).toHaveTextContent('$0')
    expect(screen.getByTestId('dispatch-usage')).not.toHaveTextContent('notional')
  })

  it('shows the error of a failed record', async () => {
    await merge({}, { taskId: 'x1', status: 'failed', error: 'disk full' })
    expect(screen.getByText('disk full')).toBeInTheDocument()
    expect(screen.queryByText('Usage limit reached: retry later')).toBeNull()
  })

  it('shows the usage-limit notice instead of the error of a limited record', async () => {
    await merge({}, { taskId: 'x1', status: 'failed', error: 'quota exceeded', usageLimited: true })
    expect(screen.getByText('Usage limit reached: retry later')).toBeInTheDocument()
    expect(screen.queryByText('quota exceeded')).toBeNull()
  })

  it('shows neither notice for a record without an error', async () => {
    await merge({}, { taskId: 'x1', status: 'succeeded' })
    expect(screen.queryByText('Usage limit reached: retry later')).toBeNull()
    expect(screen.getByTestId('dispatch-status')).toHaveTextContent('succeeded')
  })
})

describe('Dispatch: usage line and pull requests', () => {
  const show = async (record: Record<string, unknown>) => {
    stored([done('u', { status: 'pending' })])
    gateway({ u: { taskId: 'u', status: 'succeeded', ...record } })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    render(ui('/?table=zzz'))
    await tick()
    expect(statuses()).toEqual(['succeeded'])
  }
  const usage = () => screen.getByTestId('dispatch-usage')

  it('names the model alone', async () => {
    await show({ model: 'opus' })
    expect(usage().textContent).toBe('opus')
  })

  it('falls back to the requested model', async () => {
    await show({ requestedModel: 'sonnet' })
    expect(usage().textContent).toBe('sonnet')
  })

  it('does not mention a requested model equal to the one used', async () => {
    await show({ model: 'opus', requestedModel: 'opus' })
    expect(usage().textContent).toBe('opus')
  })

  it('uses singular turn and tool call', async () => {
    await show({ turns: 1, toolCalls: 1 })
    expect(usage()).toHaveTextContent('1 turn')
    expect(usage().textContent).not.toContain('turns')
    expect(usage()).toHaveTextContent('1 tool call')
    expect(usage().textContent).not.toContain('calls')
  })

  it('shows zero tool calls but omits zero turns and a missing count', async () => {
    await show({ toolCalls: 0, turns: 0 })
    expect(usage().textContent).toBe('0 tool calls')
  })

  it('omits tool calls when absent', async () => {
    await show({ model: 'opus' })
    expect(usage().textContent).not.toContain('tool')
  })

  it('lists no pull requests for an empty list', async () => {
    await show({ prs: [] })
    expect(screen.queryByTestId('dispatch-prs')).toBeNull()
  })

  it('labels pull requests by repo, number or a fallback, and links only http(s)', async () => {
    await show({
      prs: [
        { repo: 'a/b' },
        {},
        { repo: 'c/d', number: 3, url: 'http://example.com/pull/3' },
        { number: 4, url: '/redirect?to=http://example.com' },
        { number: 5, url: 'ftp://example.com/x' },
        { number: 6, url: 'HTTPS://example.com/x' },
      ],
    })
    const prs = screen.getByTestId('dispatch-prs')
    const items = within(prs).getAllByRole('listitem')
    expect(items.map((i) => i.textContent)).toEqual(['a/b', 'pull request', 'c/d#3', '#4', '#5', '#6'])
    expect(within(prs).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual([
      'http://example.com/pull/3', 'HTTPS://example.com/x',
    ])
  })
})

describe('Dispatch: the form', () => {
  it('shows the loading state while the fleet is empty and cannot dispatch', async () => {
    fleet = []
    render(ui())
    expect(screen.getByRole('option', { name: 'Loading fleet…' })).toBeInTheDocument()
    expect(screen.getByLabelText('Quest')).toHaveAttribute('placeholder', 'Waiting for fleet…')
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(screen.queryByText(/\(domain/)).toBeNull()
    await userEvent.type(screen.getByLabelText('Quest'), 'hello{Enter}')
    expect(apiPost).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Dispatch' })).toBeDisabled()
  })

  it('names the chosen knight and its domain once the fleet is loaded', () => {
    render(ui())
    expect(screen.queryByRole('option', { name: 'Loading fleet…' })).toBeNull()
    expect(screen.getByLabelText('Quest').getAttribute('placeholder')).toMatch(/^Send a quest to .* galahad \(security\)\.\.\.$/)
    expect(screen.getByText('(domain', { exact: false }).textContent).toContain('(domain security)')
    expect(screen.queryByText('—')).toBeNull()
  })

  it('keeps the fallback knight chosen after the original one returns to the fleet', async () => {
    const { rerender } = render(ui())
    await userEvent.selectOptions(screen.getByLabelText('Knight'), 'rt-ui')
    fleet = [knights[0]]
    rerender(ui())
    expect((screen.getByLabelText('Knight') as HTMLSelectElement).value).toBe('galahad')
    fleet = knights
    rerender(ui())
    expect((screen.getByLabelText('Knight') as HTMLSelectElement).value).toBe('galahad')
  })

  it('shows the roster error only when the fleet is empty', () => {
    fleet = []
    fleetError = 'gateway down'
    const { unmount } = render(ui())
    expect(screen.getByText(/Cannot load the knight roster: gateway down/)).toBeInTheDocument()
    unmount()
    fleet = knights
    render(ui())
    expect(screen.queryByText(/Cannot load the knight roster/)).toBeNull()
  })

  it('shows no roster error without an error', () => {
    fleet = []
    render(ui())
    expect(screen.queryByText(/Cannot load the knight roster/)).toBeNull()
  })

  it('enables the button only for a non-blank quest and ignores a blank one on Enter', async () => {
    render(ui())
    const input = screen.getByLabelText('Quest')
    const button = screen.getByRole('button', { name: 'Dispatch' })
    expect(button).toBeDisabled()
    await userEvent.type(input, '   {Enter}')
    expect(apiPost).not.toHaveBeenCalled()
    expect(button).toBeDisabled()
    await userEvent.type(input, 'x')
    expect(button).toBeEnabled()
  })

  it('sends the quest as typed, clears the box and starts the row as pending', async () => {
    apiPost.mockResolvedValue({ taskId: 'new-1' })
    render(ui('/?table=zzz'))
    await userEvent.type(screen.getByLabelText('Quest'), ' scan it {Enter}')
    await screen.findByText('new-1')
    expect(apiPost.mock.calls[0][1]).toEqual({ knight: 'galahad', task: ' scan it ' })
    expect((screen.getByLabelText('Quest') as HTMLInputElement).value).toBe('')
    expect(statuses()).toEqual(['pending'])
    expect(screen.queryByTestId('table-badge')).toBeNull()
    expect(screen.queryByText(/Cannot load/)).toBeNull()
  })

  it('shows the gateway table of a new dispatch', async () => {
    apiPost.mockResolvedValue({ taskId: 'new-1', roundTable: 'dev' })
    render(ui('/?table=zzz'))
    await userEvent.type(screen.getByLabelText('Quest'), 'go{Enter}')
    expect(await screen.findByTestId('table-badge')).toHaveTextContent('dev')
  })

  it('blocks a second send while the first is in flight', async () => {
    let finish: (v: unknown) => void = () => {}
    apiPost.mockReturnValue(new Promise((r) => { finish = r }))
    render(ui())
    const input = screen.getByLabelText('Quest')
    await userEvent.type(input, 'go{Enter}')
    const button = screen.getByRole('button', { name: '...' })
    expect(button).toBeDisabled()
    await userEvent.type(input, '{Enter}')
    expect(apiPost).toHaveBeenCalledTimes(1)
    await act(async () => { finish({ taskId: 'new-1', status: 'pending' }) })
    expect(await screen.findByRole('button', { name: 'Dispatch' })).toBeInTheDocument()
  })

  it('uses a fresh idempotency key after a successful send', async () => {
    render(ui())
    await userEvent.type(screen.getByLabelText('Quest'), 'same{Enter}')
    await screen.findByText('new-1')
    apiPost.mockResolvedValue({ taskId: 'new-2', status: 'pending' })
    await userEvent.type(screen.getByLabelText('Quest'), 'same{Enter}')
    await screen.findByText('new-2')
    const keys = apiPost.mock.calls.map((c) => c[2].headers['Idempotency-Key'])
    expect(keys[1]).not.toBe(keys[0])
  })

  it('uses a fresh key after a 4xx but keeps it after a network error', async () => {
    apiPost.mockRejectedValueOnce(Object.assign(new Error('bad request'), { status: 400 }))
    render(ui())
    const input = screen.getByLabelText('Quest')
    await userEvent.type(input, 'same{Enter}')
    await waitFor(() => expect(addToast).toHaveBeenCalledTimes(1))
    apiPost.mockRejectedValueOnce(new Error('offline'))
    await userEvent.type(input, '{Enter}')
    await waitFor(() => expect(addToast).toHaveBeenCalledTimes(2))
    await userEvent.type(input, '{Enter}')
    await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(3))
    const keys = apiPost.mock.calls.map((c) => c[2].headers['Idempotency-Key'])
    expect(keys[1]).not.toBe(keys[0])
    expect(keys[2]).toBe(keys[1])
  })

  it('toasts the failure and keeps the quest', async () => {
    apiPost.mockRejectedValueOnce(new Error('nope'))
    render(ui())
    await userEvent.type(screen.getByLabelText('Quest'), 'go{Enter}')
    await waitFor(() => expect(addToast).toHaveBeenCalledWith('Dispatch failed: nope', 'error'))
    expect((screen.getByLabelText('Quest') as HTMLInputElement).value).toBe('go')
    expect(screen.getByText('No quests dispatched yet. Send one above!')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Dispatch' })).toBeEnabled()
  })

  it('toasts an unknown error for a non-Error rejection', async () => {
    apiPost.mockRejectedValueOnce('weird')
    render(ui())
    await userEvent.type(screen.getByLabelText('Quest'), 'go{Enter}')
    await waitFor(() => expect(addToast).toHaveBeenCalledWith('Dispatch failed: unknown error', 'error'))
  })
})

describe('Dispatch: task history', () => {
  const ev = (type: 'task' | 'result', id: string, ts: string, extra: Partial<NatsEvent> = {}, data: Record<string, unknown> = {}): NatsEvent =>
    ({ type, subject: `rt-dev.${type}s.${id}`, timestamp: ts, data: { task_id: id, knight: 'Rt-ui', ...data }, ...extra }) as NatsEvent

  it('labels each row as task, done or failed', async () => {
    events = [
      ev('task', 't1', '2026-11-24T10:00:00Z', { table: 'roundtable-dev' }, { task: 'do it' }),
      ev('result', 't1', '2026-11-24T10:01:00Z', { table: 'roundtable-dev' }, { success: true, result: 'fine' }),
      ev('result', 't2', '2026-11-24T10:02:00Z', { table: 'roundtable-dev' }, { success: false, result: 'broke' }),
    ]
    render(ui())
    const rows = within(screen.getByTestId('task-history')).getAllByTestId('task-row')
    expect(rows.map((r) => r.querySelector('span')?.textContent)).toEqual(['failed', 'done', 'task'])
    expect(screen.queryByText('No tasks seen yet.')).toBeNull()
    expect(within(rows[2]).getByText('do it')).toBeInTheDocument()
    expect(within(rows[0]).getByText('rt-ui')).toBeInTheDocument()
    expect(within(rows[2]).queryByText('rt-ui')).toBeNull()
  })

  it('shows the empty state without events', () => {
    render(ui())
    expect(screen.getByText('No tasks seen yet.')).toBeInTheDocument()
    expect(within(screen.getByTestId('task-history')).queryAllByTestId('task-row')).toHaveLength(0)
  })

  it('derives a row\'s table from the polled table list', async () => {
    events = [ev('result', 't9', '2026-11-24T10:00:00Z', {}, { success: true })]
    render(ui())
    await waitFor(() => expect(within(screen.getByTestId('task-history')).getByTestId('table-badge')).toHaveTextContent('roundtable-dev'))
  })

  it('follows new events', () => {
    events = [ev('result', 't1', '2026-11-24T10:00:00Z', { table: 'roundtable-dev' })]
    const { rerender } = render(ui())
    expect(screen.getAllByTestId('task-row')).toHaveLength(1)
    events = [...events, ev('result', 't2', '2026-11-24T10:01:00Z', { table: 'roundtable-dev' })]
    rerender(ui())
    expect(screen.getAllByTestId('task-row')).toHaveLength(2)
  })

  it('hides the table badges when a table is chosen', () => {
    events = [ev('result', 't1', '2026-11-24T10:00:00Z', { table: 'roundtable-dev' })]
    render(ui('/?table=roundtable-dev'))
    expect(screen.queryByTestId('table-badge')).toBeNull()
  })
})
