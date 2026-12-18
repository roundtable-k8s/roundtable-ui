import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { OvernightPage } from './Overnight'
import { NOTIONAL_HINT } from '../lib/cost'
import { formatTimestampOrDate } from '../lib/format'

const NOW = Date.parse('2026-03-10T08:00:00Z')
const ago = (h: number) => new Date(NOW - h * 3600_000).toISOString()

const chains = [
  { name: 'ok-run', namespace: 'ns', phase: 'Succeeded', completionTime: ago(2), costUSD: '1.25', notionalCostUSD: '0.25' },
  { name: 'bad-run', namespace: 'ns', phase: 'Failed', completionTime: ago(3), costUSD: '0.75' },
  { name: 'day-old', namespace: 'ns', phase: 'Failed', completionTime: ago(20), costUSD: '2' },
]
const deadLetters = { deadLetters: [{ taskId: 't1', knight: 'galahad', state: 'open', reason: 'timeout', attempt: 1, deadLetteredAt: ago(1), updatedAt: ago(1) }] }
const schedules = { schedules: [
  { name: 'nightly', namespace: 'ops', lastRunAt: ago(4), lastResult: { time: ago(4), outcome: 'failed' } },
  { name: 'old', namespace: 'ops', lastRunAt: ago(30), lastResult: { time: ago(30), outcome: 'succeeded' } },
] }

let fail: string | null = null
const respond = (url: string) => {
  if (fail && url.startsWith(fail)) return Promise.resolve(new Response('boom', { status: 500 }))
  const body = url.startsWith('/api/chains') ? chains : url.startsWith('/api/dead-letters') ? deadLetters : schedules
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }))
}

function Loc() { return <div data-testid="loc">{useLocation().search}</div> }
const renderPage = (url = '/overnight') =>
  render(<MemoryRouter initialEntries={[url]}><OvernightPage /><Loc /></MemoryRouter>)

beforeEach(() => {
  fail = null
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => respond(String(input))))
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

const stat = (label: string) => screen.getAllByText(label)[0].closest('div')!.parentElement!

describe('OvernightPage', () => {
  it('summarises the default 12 hour window', async () => {
    renderPage()
    expect(await screen.findByRole('link', { name: 'bad-run' })).toHaveAttribute('href', '/chains?chain=bad-run')
    expect(screen.queryByRole('link', { name: 'day-old' })).toBeNull()
    expect(within(stat('Runs finished')).getByText('2')).toBeInTheDocument()
    expect(within(stat('Succeeded')).getByText('1')).toBeInTheDocument()
    expect(within(stat('Failed')).getByText('1')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'galahad' })).toHaveAttribute('href', '/failed')
    expect(screen.getByRole('link', { name: 'nightly' })).toHaveAttribute('href', '/schedules/ops/nightly')
    expect(screen.queryByRole('link', { name: 'old' })).toBeNull()
  })

  it('shows the date for a run that finished yesterday', async () => {
    renderPage('/overnight?since=24h')
    const row = (await screen.findByRole('link', { name: 'day-old' })).closest('li')!
    expect(row.textContent).toContain(new Date(NOW - 20 * 3600_000).toLocaleString())
  })

  it('reads ?since= and widens the window', async () => {
    renderPage('/overnight?since=24h')
    expect(await screen.findByRole('link', { name: 'day-old' })).toBeInTheDocument()
    expect(within(stat('Failed')).getByText('2')).toBeInTheDocument()
  })

  it('writes since to the URL when changed', async () => {
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) })
    renderPage()
    await screen.findByRole('link', { name: 'bad-run' })
    await user.selectOptions(screen.getByLabelText('Since'), '24h')
    expect(screen.getByTestId('loc')).toHaveTextContent('?since=24h')
    expect(await screen.findByRole('link', { name: 'day-old' })).toBeInTheDocument()
  })

  it('shows an error for the failing endpoint only', async () => {
    fail = '/api/dead-letters'
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('Dead letters')
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    await waitFor(() => expect(screen.getByRole('link', { name: 'bad-run' })).toBeInTheDocument())
    expect(screen.getByRole('link', { name: 'nightly' })).toBeInTheDocument()
  })
})

describe('OvernightPage truncated chain list', () => {
  it('reads the total from the list response with one chains request', async () => {
    const many = Array.from({ length: 500 }, (_, i) => ({ name: `c-${i}`, namespace: 'ns', phase: 'Succeeded', completionTime: ago(2) }))
    const fetchMock = vi.fn((input: RequestInfo | URL) => String(input).startsWith('/api/chains')
      ? Promise.resolve(new Response(JSON.stringify(many), { status: 200, headers: { 'Content-Type': 'application/json', 'X-Total-Count': '731' } }))
      : respond(String(input)))
    vi.stubGlobal('fetch', fetchMock)
    renderPage()
    expect(await screen.findByText(/showing 500 of 731/)).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(c => String(c[0]).startsWith('/api/chains')).length).toBe(1)
  })

  it('requests chains and schedules for ?table= and narrows dead letters to it', async () => {
    deadLetters.deadLetters.push({ taskId: 't2', knight: 'kay', state: 'open', reason: 'x', attempt: 1, deadLetteredAt: ago(1), updatedAt: ago(1), table: 'b' } as never)
    deadLetters.deadLetters[0] = { ...deadLetters.deadLetters[0], table: 'a' } as never
    renderPage('/overnight?table=a')
    expect(await screen.findByRole('link', { name: 'galahad' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'kay' })).toBeNull()
    const urls = vi.mocked(fetch).mock.calls.map((c) => String(c[0]))
    expect(urls.find((u) => u.startsWith('/api/chains'))).toContain('table=a')
    expect(urls.find((u) => u.startsWith('/api/schedules'))).toBe('/api/schedules?table=a')
    expect(urls.find((u) => u.startsWith('/api/dead-letters'))).toBeDefined()
    deadLetters.deadLetters.length = 1
  })
})

type Body = unknown
interface Serve {
  chains?: Body; total?: string; dead?: Body; schedules?: Body
  /** URL prefixes answered with a 500. */
  fail?: string[]
  /** URL prefixes that never answer. */
  pending?: string[]
}
/** Stubs fetch with per-endpoint bodies; the stub is returned so a test can count requests. */
function serve(o: Serve = {}) {
  const mock = vi.fn((input: RequestInfo | URL) => {
    const url = String(input)
    const key = url.startsWith('/api/chains') ? 'chains' : url.startsWith('/api/dead-letters') ? 'dead' : 'schedules'
    if (o.pending?.some((u) => url.startsWith(u))) return new Promise<Response>(() => {})
    if (o.fail?.some((u) => url.startsWith(u))) return Promise.resolve(new Response('boom', { status: 500 }))
    const body = key === 'chains' ? ('chains' in o ? o.chains : chains) : key === 'dead' ? (o.dead ?? deadLetters) : (o.schedules ?? schedules)
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (key === 'chains' && o.total) headers['X-Total-Count'] = o.total
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers }))
  })
  vi.stubGlobal('fetch', mock)
  return mock
}
const calls = (m: ReturnType<typeof serve>, prefix: string) => m.mock.calls.filter((c) => String(c[0]).startsWith(prefix)).length
const pad = (n: number) => String(n).padStart(2, '0')
const local = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const section = (name: string) => screen.getByRole('region', { name })
const heading = (name: string) => within(section(name)).getByRole('heading')

describe('OvernightPage since controls', () => {
  it('shows the window start in the From field in local time with padded parts', async () => {
    serve()
    renderPage('/overnight?since=2026-03-05T04:07')
    expect(screen.getByLabelText('From')).toHaveValue('2026-03-05T04:07')
    expect(screen.getByLabelText('Since')).toHaveValue('custom')
    await screen.findByRole('link', { name: 'galahad' })
  })

  it('selects the preset that matches ?since=', async () => {
    serve()
    renderPage('/overnight?since=24h')
    expect(screen.getByLabelText('Since')).toHaveValue('24h')
    expect(screen.getByLabelText('From')).toHaveValue(local(NOW - 24 * 3600_000))
    await screen.findByRole('link', { name: 'galahad' })
  })

  it('defaults to the 12 hour preset', async () => {
    serve()
    renderPage()
    expect(screen.getByLabelText('Since')).toHaveValue('12h')
    expect(screen.getByLabelText('From')).toHaveValue(local(NOW - 12 * 3600_000))
    await screen.findByRole('link', { name: 'galahad' })
  })

  it('choosing Custom time keeps the current window start as the since value', async () => {
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) })
    serve()
    renderPage()
    await screen.findByRole('link', { name: 'galahad' })
    await user.selectOptions(screen.getByLabelText('Since'), 'custom')
    expect(decodeURIComponent(screen.getByTestId('loc').textContent!)).toBe(`?since=${local(NOW - 12 * 3600_000)}`)
    expect(screen.getByLabelText('Since')).toHaveValue('custom')
  })

  it('applies a time typed into From and ignores clearing it', async () => {
    serve()
    renderPage()
    await screen.findByRole('link', { name: 'galahad' })
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-03-09T19:30' } })
    expect(decodeURIComponent(screen.getByTestId('loc').textContent!)).toBe('?since=2026-03-09T19:30')
    expect(screen.getByLabelText('From')).toHaveValue('2026-03-09T19:30')
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '' } })
    expect(decodeURIComponent(screen.getByTestId('loc').textContent!)).toBe('?since=2026-03-09T19:30')
    expect(screen.getByLabelText('From')).toHaveValue('2026-03-09T19:30')
  })
})

describe('OvernightPage loading', () => {
  it('shows a spinner and dashes until a list answers, with no counts yet', async () => {
    serve({ pending: ['/api/chains', '/api/dead-letters', '/api/schedules'] })
    renderPage()
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument()
    for (const l of ['Runs finished', 'Succeeded', 'Failed', 'Cost']) expect(within(stat(l)).getByText('—')).toBeInTheDocument()
    expect(heading('Failed runs')).toHaveTextContent(/^Failed runs$/)
    expect(heading('Open dead letters')).toHaveTextContent(/^Open dead letters$/)
    expect(heading('Schedule firings')).toHaveTextContent(/^Schedule firings$/)
    expect(screen.queryByText(/No failed runs/)).toBeNull()
    expect(screen.queryByText(/No open dead letters/)).toBeNull()
    expect(screen.queryByText(/No schedule fired/)).toBeNull()
    expect(screen.queryByTestId('chains-cut')).toBeNull()
    expect(screen.queryByTestId('dead-cut')).toBeNull()
  })

  it.each([
    ['chains', ['/api/dead-letters', '/api/schedules']],
    ['dead letters', ['/api/chains', '/api/schedules']],
    ['schedules', ['/api/chains', '/api/dead-letters']],
  ])('drops the spinner once the %s answer, while the others are still loading', async (_n, pending) => {
    serve({ pending })
    renderPage()
    await waitFor(() => expect(screen.queryByRole('status', { name: 'Loading' })).toBeNull())
  })

  it('shows no spinner once all lists are loaded', async () => {
    serve()
    renderPage()
    await screen.findByRole('link', { name: 'galahad' })
    expect(screen.queryByRole('status', { name: 'Loading' })).toBeNull()
  })

  it('dashes only the stats whose list has not answered', async () => {
    serve({ pending: ['/api/chains'] })
    renderPage()
    await screen.findByRole('link', { name: 'galahad' })
    expect(within(stat('Runs finished')).getByText('—')).toBeInTheDocument()
  })
})

describe('OvernightPage refresh', () => {
  it('reloads all three lists', async () => {
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) })
    const m = serve()
    renderPage()
    await screen.findByRole('link', { name: 'galahad' })
    expect([calls(m, '/api/chains'), calls(m, '/api/dead-letters'), calls(m, '/api/schedules')]).toEqual([1, 1, 1])
    await user.click(screen.getByRole('button', { name: /Refresh/ }))
    await waitFor(() => expect([calls(m, '/api/chains'), calls(m, '/api/dead-letters'), calls(m, '/api/schedules')]).toEqual([2, 2, 2]))
  })

  it.each([
    ['chains', ['/api/dead-letters', '/api/schedules']],
    ['dead letters', ['/api/chains', '/api/schedules']],
    ['schedules', ['/api/chains', '/api/dead-letters']],
  ])('moves the window forward to when the %s were last loaded', async (_n, failing) => {
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) })
    // Finished 10h ago: inside the 12h window now, outside it 6h later.
    const body = [{ name: 'late', namespace: 'ns', phase: 'Failed', completionTime: ago(10) }]
    const dl = { deadLetters: [{ taskId: 'late-dl', knight: 'lancelot', state: 'open', reason: 'r', attempt: 1, deadLetteredAt: ago(10), updatedAt: ago(10) }] }
    const sc = { schedules: [{ name: 'late-sched', namespace: 'ops', lastRunAt: ago(10), lastResult: { time: ago(10), outcome: 'failed' } }] }
    const m = serve({ chains: body, dead: dl, schedules: sc })
    renderPage()
    await screen.findByRole('link', { name: 'late' })
    // Only one list answers the refresh; the others keep their first load time.
    m.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (failing.some((u) => url.startsWith(u))) return Promise.resolve(new Response('boom', { status: 500 }))
      const b = url.startsWith('/api/chains') ? body : url.startsWith('/api/dead-letters') ? dl : sc
      return Promise.resolve(new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    })
    vi.setSystemTime(NOW + 6 * 3600_000)
    await user.click(screen.getByRole('button', { name: /Refresh/ }))
    const gone = _n === 'chains' ? 'late' : _n === 'dead letters' ? 'lancelot' : 'late-sched'
    await waitFor(() => expect(screen.queryByRole('link', { name: gone })).toBeNull())
  })
})

describe('OvernightPage spinner while one list loads', () => {
  const all = ['/api/chains', '/api/dead-letters', '/api/schedules']
  it.each(all)('shows the spinner while only %s is loading and the others failed', async (loadingUrl) => {
    serve({ pending: [loadingUrl], fail: all.filter((u) => u !== loadingUrl) })
    renderPage()
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2))
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument()
  })

  it('shows no spinner once every list has failed, also after a refresh', async () => {
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) })
    const m = serve({ fail: all })
    renderPage()
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(3))
    expect(screen.queryByRole('status', { name: 'Loading' })).toBeNull()
    await user.click(screen.getByRole('button', { name: /Refresh/ }))
    await waitFor(() => expect(calls(m, '/api/chains')).toBe(2))
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(3))
    expect(screen.queryByRole('status', { name: 'Loading' })).toBeNull()
  })

  it('shows the spinner while a refresh is unanswered after every list has failed', async () => {
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) })
    const seen = new Set<string>()
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      const key = all.find((u) => url.startsWith(u))!
      if (seen.has(key)) return new Promise<Response>(() => {})
      seen.add(key)
      return Promise.resolve(new Response('boom', { status: 500 }))
    }))
    renderPage()
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(3))
    expect(screen.queryByRole('status', { name: 'Loading' })).toBeNull()
    await user.click(screen.getByRole('button', { name: /Refresh/ }))
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument()
  })

  it('refreshes the lists of the table selected after the page opened', async () => {
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) })
    const m = serve()
    function Go() { const nav = useNavigate(); return <button onClick={() => nav('/overnight?table=b')}>go-b</button> }
    render(<MemoryRouter initialEntries={['/overnight']}><OvernightPage /><Go /></MemoryRouter>)
    await screen.findByRole('link', { name: 'galahad' })
    await user.click(screen.getByRole('button', { name: 'go-b' }))
    await waitFor(() => expect(m.mock.calls.some((c) => String(c[0]).startsWith('/api/chains') && String(c[0]).includes('table=b'))).toBe(true))
    const before = calls(m, '/api/chains')
    await user.click(screen.getByRole('button', { name: /Refresh/ }))
    await waitFor(() => expect(calls(m, '/api/chains')).toBe(before + 1))
    expect(String(m.mock.calls.filter((c) => String(c[0]).startsWith('/api/chains')).at(-1)![0])).toContain('table=b')
  })
})

describe('OvernightPage cost', () => {
  it('shows spend without the notional part, and the notional amount with its hint', async () => {
    serve()
    renderPage()
    await screen.findByRole('link', { name: 'bad-run' })
    expect(within(stat('Cost')).getByText('$1.75')).toBeInTheDocument()
    expect(within(stat('Cost')).getByText('+ $0.25 notional')).toBeInTheDocument()
    expect(screen.getByText(NOTIONAL_HINT)).toBeInTheDocument()
  })

  it('shows no notional line or hint when nothing is notional', async () => {
    serve({ chains: [{ name: 'a', namespace: 'ns', phase: 'Succeeded', completionTime: ago(1), costUSD: '2.5', notionalCostUSD: '0' }] })
    renderPage()
    await within(stat('Succeeded')).findByText('1')
    expect(within(stat('Cost')).getByText('$2.50')).toBeInTheDocument()
    expect(screen.queryByText(/notional/i)).toBeNull()
    expect(screen.queryByText(NOTIONAL_HINT)).toBeNull()
  })
})

describe('OvernightPage panels', () => {
  it('counts each list in its heading', async () => {
    serve()
    renderPage()
    await screen.findByRole('link', { name: 'bad-run' })
    expect(heading('Failed runs')).toHaveTextContent(/^Failed runs \(1\)$/)
    expect(heading('Open dead letters')).toHaveTextContent(/^Open dead letters \(1\)$/)
    expect(heading('Schedule firings')).toHaveTextContent(/^Schedule firings \(1, 1 not succeeded\)$/)
    expect(screen.queryByText(/No failed runs/)).toBeNull()
    expect(screen.queryByText(/No open dead letters/)).toBeNull()
    expect(screen.queryByText(/No schedule fired/)).toBeNull()
  })

  it('says so when a window has no failed runs, dead letters or schedule firings', async () => {
    serve({ chains: [], dead: { deadLetters: [] }, schedules: { schedules: [] } })
    renderPage()
    expect(await screen.findByText('No failed runs in this window.')).toBeInTheDocument()
    expect(screen.getByText('No open dead letters in this window.')).toBeInTheDocument()
    expect(screen.getByText('No schedule fired in this window.')).toBeInTheDocument()
    expect(heading('Schedule firings')).toHaveTextContent(/^Schedule firings \(0, 0 not succeeded\)$/)
  })

  it('treats an answer without the list field as an empty list', async () => {
    serve({ chains: null, total: '5', dead: {}, schedules: {} })
    renderPage()
    expect(await screen.findByText('No open dead letters in this window.')).toBeInTheDocument()
    expect(screen.getByText('No schedule fired in this window.')).toBeInTheDocument()
    expect(screen.getByTestId('chains-cut')).toHaveTextContent('Chains: showing 0 of 5; older runs may be missing.')
  })

  it('shows an error for the failing chains and schedules endpoints only', async () => {
    serve({ fail: ['/api/chains', '/api/schedules'] })
    renderPage()
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2))
    const alerts = screen.getAllByRole('alert').map((a) => a.textContent)
    expect(alerts.some((t) => t!.startsWith('Chains: '))).toBe(true)
    expect(alerts.some((t) => t!.startsWith('Schedules: '))).toBe(true)
    expect(await screen.findByRole('link', { name: 'galahad' })).toBeInTheDocument()
  })

  it('shows no error banner and no truncation note when everything loads', async () => {
    serve()
    renderPage()
    await screen.findByRole('link', { name: 'bad-run' })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByTestId('chains-cut')).toBeNull()
    expect(screen.queryByTestId('dead-cut')).toBeNull()
  })

  it('notes a truncated chain list with the exact wording', async () => {
    serve({ chains, total: '731' })
    renderPage()
    expect(await screen.findByTestId('chains-cut')).toHaveTextContent('Chains: showing 3 of 731; older runs may be missing.')
  })

  it.each([[99, false], [100, true]])('with %i dead letters the cap note is %s', async (n, shown) => {
    const many = { deadLetters: Array.from({ length: n }, (_, i) => ({ taskId: `d-${i}`, knight: `k${i}`, state: 'open', reason: 'r', attempt: 1, deadLetteredAt: ago(1), updatedAt: ago(1) })) }
    serve({ dead: many })
    renderPage()
    await screen.findByRole('link', { name: 'k0' })
    if (shown) expect(screen.getByTestId('dead-cut')).toHaveTextContent('Dead letters: showing the newest 100 (the list is capped, there may be more).')
    else expect(screen.queryByTestId('dead-cut')).toBeNull()
  })

  it('lists a failed run with its phase and finish time', async () => {
    serve()
    renderPage()
    const row = (await screen.findByRole('link', { name: 'bad-run' })).closest('li')!
    expect(row).toHaveTextContent(`bad-run · Failed · ${formatTimestampOrDate(ago(3))}`)
  })

  it('lists a dead letter with its reason, time and error excerpt only when it has an error', async () => {
    serve({ dead: { deadLetters: [
      { taskId: 'a', knight: 'galahad', state: 'open', reason: 'timeout', attempt: 1, deadLetteredAt: ago(1), updatedAt: ago(1), error: 'first line\nsecond' },
      { taskId: 'b', knight: 'kay', state: 'open', reason: 'crash', attempt: 1, deadLetteredAt: ago(2), updatedAt: ago(2) },
    ] } })
    renderPage()
    const withErr = (await screen.findByRole('link', { name: 'galahad' })).closest('li')!
    expect(withErr).toHaveTextContent(`galahad · timeout · ${formatTimestampOrDate(ago(1))} · first line`)
    expect(withErr.textContent).not.toContain('second')
    const noErr = screen.getByRole('link', { name: 'kay' }).closest('li')!
    expect(noErr.textContent!.trim()).toBe(`kay · crash · ${formatTimestampOrDate(ago(2))}`)
  })

  it('lists a fired schedule with its outcome, and Unknown when it has no result yet', async () => {
    serve({ schedules: { schedules: [
      { name: 'nightly', namespace: 'ops', lastRunAt: ago(4), lastResult: { time: ago(4), outcome: 'failed' } },
      { name: 'fresh', namespace: 'ops', lastRunAt: ago(5) },
    ] } })
    renderPage()
    const nightly = (await screen.findByRole('link', { name: 'nightly' })).closest('li')!
    expect(nightly).toHaveTextContent(`nightlyFailed · ${formatTimestampOrDate(ago(4))}`)
    const fresh = screen.getByRole('link', { name: 'fresh' }).closest('li')!
    expect(fresh).toHaveTextContent(`freshUnknown · ${formatTimestampOrDate(ago(5))}`)
  })

  it('gives each row of a list its own key', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    serve({
      chains: [
        { name: 'r1', namespace: 'ns', phase: 'Failed', completionTime: ago(1) },
        { name: 'r2', namespace: 'ns', phase: 'Failed', completionTime: ago(2) },
      ],
      schedules: { schedules: [
        { name: 's1', namespace: 'ops', lastRunAt: ago(1), lastResult: { time: ago(1), outcome: 'failed' } },
        { name: 's2', namespace: 'ops', lastRunAt: ago(2), lastResult: { time: ago(2), outcome: 'failed' } },
      ] },
    })
    renderPage()
    await screen.findByRole('link', { name: 'r2' })
    await screen.findByRole('link', { name: 's2' })
    expect(err.mock.calls.filter((c) => String(c[0]).includes('same key'))).toEqual([])
    err.mockRestore()
  })
})
