import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import { MemoryRouter, Link, useLocation } from 'react-router-dom'
import { HistoryEvents, HistoryTable, RetentionNotice } from './History'
import { formatDateTime } from '../lib/format'
import { isoToLocalInput, type HistoryEvent, type HistoryEventsResponse } from '../lib/historyEvents'

const NOW = Date.parse('2026-12-02T12:00:00Z')
const OLDEST = { run: '2026-12-01T00:00:00Z', task: '2026-11-25T00:00:00Z', 'dead-letter': '2026-11-01T00:00:00Z' }
const page1: HistoryEventsResponse = {
  events: [
    { kind: 'run', id: 'rt/r1', time: '2026-12-01T10:00:00Z', outcome: 'succeeded', chain: 'nightly', knight: 'kay' },
    { kind: 'task', id: 't1', time: '2026-12-01T09:00:00Z', outcome: 'failed', knight: 'lancelot', chain: 'ignored-chain' },
  ],
  nextCursor: 'c2',
  oldest: OLDEST,
}
const page2: HistoryEventsResponse = {
  events: [{ kind: 'dead-letter', id: 'd1', time: '2026-12-01T08:00:00Z', outcome: 'failed', knight: 'galahad' }],
  oldest: OLDEST,
}

interface Call { url: string; signal?: AbortSignal | null }
const calls: Call[] = []
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
function stubFetch(fn: (url: string) => Response | Promise<Response>) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.includes('/api/config')) return json({})
    calls.push({ url, signal: init?.signal })
    return fn(url)
  }))
}
const params = (i: number) => new URL(calls[i].url, 'http://x').searchParams
const last = () => params(calls.length - 1)

function Loc() { return <div data-testid="loc">{useLocation().search}</div> }
const renderEvents = (url = '/history') =>
  render(<MemoryRouter initialEntries={[url]}><HistoryEvents /><Loc /><Link to="/history?knight=zz&chain=yy">go</Link></MemoryRouter>)

beforeEach(() => { vi.spyOn(Date, 'now').mockReturnValue(NOW) })
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); calls.length = 0 })

describe('HistoryTable', () => {
  const events: HistoryEvent[] = [
    { kind: 'run', id: 'rt/r1', time: '2026-12-01T10:00:00Z', chain: 'nightly', knight: 'kay', outcome: 'succeeded' },
    { kind: 'task', id: 't1', time: '2026-12-01T09:00:00Z', knight: 'lancelot', chain: 'ignored-chain' },
    { kind: 'dead-letter', id: 'd1', time: '2026-12-01T08:00:00Z' },
    { kind: 'run', id: 'rt/r2', time: '2026-12-01T07:00:00Z' },
    { kind: 'bogus' as never, id: 'x<b>1', time: '2026-12-01T06:00:00Z' },
  ]

  it('has the five column headers and a row per event', () => {
    render(<MemoryRouter><HistoryTable events={events} /></MemoryRouter>)
    expect(screen.getByRole('table', { name: 'History' })).toBeTruthy()
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Time', 'Kind', 'What', 'Outcome', 'Trace'])
    expect(screen.getAllByRole('row')).toHaveLength(events.length + 1)
  })

  it('shows kind labels, a tone per kind and the sanitized raw kind when unknown', () => {
    render(<MemoryRouter><HistoryTable events={events} /></MemoryRouter>)
    const rows = screen.getAllByRole('row').slice(1)
    const badge = (i: number) => within(rows[i]).getAllByRole('cell')[1].querySelector('span')!
    expect(badge(0).textContent).toBe('Run')
    expect(badge(1).textContent).toBe('Task')
    expect(badge(2).textContent).toBe('Dead letter')
    expect(badge(4).textContent).toBe('bogus')
    // each known kind has its own colour; an unknown kind is neutral
    const tones = [0, 1, 2, 4].map((i) => badge(i).className)
    expect(new Set(tones).size).toBe(4)
    expect(badge(0).className).toBe(badge(3).className)
  })

  it('names the chain of a run and the knight/chain context, but not the chain of a task', () => {
    render(<MemoryRouter><HistoryTable events={events} /></MemoryRouter>)
    expect(screen.getByText('kay · nightly').tagName).toBe('DIV')
    expect(screen.getByText('lancelot').tagName).toBe('DIV')
    expect(screen.queryByText(/ignored-chain/)).toBeNull()
    expect(screen.getByRole('link', { name: 'nightly' })).toBeTruthy()
    // a run with no chain is labelled by its id
    expect(screen.getByText('rt/r2').tagName).toBe('SPAN')
  })

  it('adds no context line when there is no knight or chain', () => {
    render(<MemoryRouter><HistoryTable events={[events[3]]} /></MemoryRouter>)
    const what = screen.getAllByRole('cell')[2]
    expect(what.textContent).toBe('rt/r2')
    expect(what.querySelector('div.text-xs.text-gray-400:not(.line-clamp-2)')).toBeNull()
  })

  it('shows the outcome, or a dash when there is none', () => {
    render(<MemoryRouter><HistoryTable events={events.slice(0, 3)} /></MemoryRouter>)
    const rows = screen.getAllByRole('row').slice(1)
    expect(within(rows[0]).getAllByRole('cell')[3].textContent).toBe('succeeded')
    expect(within(rows[2]).getAllByRole('cell')[3].textContent).toBe('—')
  })

  it('keeps events that share an id apart by kind and time', () => {
    const same = [
      { kind: 'run', id: 'same', time: '2026-12-01T10:00:00Z' },
      { kind: 'run', id: 'same', time: '2026-12-01T11:00:00Z' },
    ] as HistoryEvent[]
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<MemoryRouter><HistoryTable events={same} /></MemoryRouter>)
    expect(err.mock.calls.flat().join(' ')).not.toMatch(/same key/)
  })
})

describe('RetentionNotice', () => {
  it('lists the oldest time per kind, separated by semicolons, skipping kinds without one', () => {
    const { container } = render(<RetentionNotice since="2026-12-01T00:00:00Z" kinds={['run', 'task', 'dead-letter']}
      oldest={{ task: OLDEST.task, 'dead-letter': OLDEST['dead-letter'] }} />)
    expect(container.querySelector('p')!.textContent).toBe(
      `Oldest shown, per kind: tasks ${formatDateTime(OLDEST.task)}; dead letters ${formatDateTime(OLDEST['dead-letter'])} (an estimate from the gateway's retention settings).`)
  })

  it('copes with no oldest times at all', () => {
    const { container } = render(<RetentionNotice since="2026-12-01T00:00:00Z" kinds={['run']} oldest={undefined} />)
    expect(container.querySelector('p')!.textContent).toBe("Oldest shown, per kind:  (an estimate from the gateway's retention settings).")
  })

  it('warns with every truncated kind and its time', () => {
    render(<RetentionNotice since="2026-10-01T00:00:00Z" kinds={['run', 'task', 'dead-letter']} oldest={OLDEST} />)
    expect(screen.getByRole('status').textContent).toBe(
      `This range starts before the server keeps runs (from ${formatDateTime(OLDEST.run)}), tasks (from ${formatDateTime(OLDEST.task)}), dead letters (from ${formatDateTime(OLDEST['dead-letter'])}). An empty older stretch there does not mean nothing happened.`)
  })

  it('shows no warning, error or not-read line when nothing is wrong', () => {
    render(<RetentionNotice since="2026-12-01T00:00:00Z" kinds={['run']} oldest={undefined} />)
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText(/Not read/)).toBeNull()
  })

  it('names each kind that could not be read, sanitized', () => {
    render(<RetentionNotice since="2026-12-01T00:00:00Z" kinds={['run']} oldest={OLDEST}
      errors={[{ kind: 'dead-letter', error: 'down' }, { kind: 'x' as never, error: 'bad' }]} />)
    const alerts = screen.getAllByRole('alert')
    expect(alerts.map((a) => a.textContent)).toEqual([
      'Dead letters could not be read (down); the rows below are missing them.',
      'xs could not be read (bad); the rows below are missing them.',
    ])
  })

  it('says which kinds were not read and why', () => {
    render(<RetentionNotice since="2026-12-01T00:00:00Z" kinds={['run']} oldest={OLDEST} skipped={{ task: 'turned off', 'dead-letter': 'no access' }} />)
    expect(screen.getByText(/Not read/).textContent).toBe('Not read: tasks (turned off); dead letters (no access).')
  })

  it('leaves out kinds that were read', () => {
    render(<RetentionNotice since="2026-12-01T00:00:00Z" kinds={['run']} oldest={OLDEST} skipped={{ task: 'turned off' }} />)
    expect(screen.getByText(/Not read/).textContent).toBe('Not read: tasks (turned off).')
  })
})

describe('HistoryEvents request and defaults', () => {
  it('asks for the last 24 hours with no other filter, and shows the defaults', async () => {
    stubFetch(() => json({ ...page1, nextCursor: undefined }))
    renderEvents()
    await screen.findByText('t1')
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe(`/api/history/events?since=${encodeURIComponent(new Date(NOW - 86400_000).toISOString())}&limit=50`)
    expect(screen.getByRole('radio', { name: '24 hours' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('radio', { name: 'Custom' })).toBeTruthy()
    expect((screen.getByLabelText('Knight') as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('Chain') as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('Outcome') as HTMLSelectElement).value).toBe('')
    expect(screen.queryByLabelText('From')).toBeNull()
    expect(screen.queryByLabelText(/^To/)).toBeNull()
    for (const k of ['Runs', 'Tasks', 'Dead letters']) expect((screen.getByLabelText(k) as HTMLInputElement).checked).toBe(true)
  })

  it('treats an unknown range or outcome in the URL as the default', async () => {
    stubFetch(() => json({ ...page1, nextCursor: undefined }))
    renderEvents('/history?range=bogus&outcome=bogus')
    await screen.findByText('t1')
    expect(screen.getByRole('radio', { name: '24 hours' }).getAttribute('aria-checked')).toBe('true')
    expect(last().get('outcome')).toBeNull()
    expect((screen.getByLabelText('Outcome') as HTMLSelectElement).value).toBe('')
  })

  it('starts from the filters in the URL', async () => {
    stubFetch(() => json({ ...page1, nextCursor: undefined }))
    renderEvents('/history?range=7d&knight=kay&chain=nightly&outcome=failed&kinds=run,task')
    await screen.findByText('t1')
    expect(last().get('since')).toBe(new Date(NOW - 7 * 86400_000).toISOString())
    expect(last().get('knight')).toBe('kay')
    expect(last().get('chain')).toBe('nightly')
    expect(last().get('outcome')).toBe('failed')
    expect(last().get('kinds')).toBe('run,task')
    expect((screen.getByLabelText('Knight') as HTMLInputElement).value).toBe('kay')
    expect((screen.getByLabelText('Chain') as HTMLInputElement).value).toBe('nightly')
    expect((screen.getByLabelText('Dead letters') as HTMLInputElement).checked).toBe(false)
  })

  it('passes an abort signal that fires when the page goes away', async () => {
    stubFetch(() => json({ ...page1, nextCursor: undefined }))
    const { unmount } = renderEvents()
    await screen.findByText('t1')
    expect(calls[0].signal).toBeTruthy()
    expect(calls[0].signal!.aborted).toBe(false)
    unmount()
    expect(calls[0].signal!.aborted).toBe(true)
  })

  it('shows a response without events as empty', async () => {
    stubFetch(() => json({ oldest: OLDEST }))
    renderEvents()
    expect(await screen.findByText('Nothing in this range')).toBeTruthy()
    expect(screen.getByText('No runs, tasks or dead letters match these filters in this range.')).toBeTruthy()
  })

  it('shows the retention note only once the first page has arrived', async () => {
    const pending: Array<(r: Response) => void> = []
    stubFetch(() => new Promise<Response>((res) => { pending.push(res) }))
    renderEvents()
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(screen.getByText('Loading history…')).toBeTruthy()
    expect(screen.queryByTestId('history-retention')).toBeNull()
    await act(async () => { pending[0](json({ ...page1, nextCursor: undefined })) })
    expect(await screen.findByTestId('history-retention')).toBeTruthy()
    expect(screen.queryByText('Loading history…')).toBeNull()
    // changing a filter drops the old note and rows until the new answer arrives
    fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'failed' } })
    await waitFor(() => expect(calls).toHaveLength(2))
    expect(screen.queryByTestId('history-retention')).toBeNull()
    expect(screen.queryByText('t1')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
    await act(async () => { pending[1](json({ ...page1, nextCursor: undefined })) })
    expect(await screen.findByText('t1')).toBeTruthy()
  })

  it('clears an earlier failure when the request is repeated', async () => {
    let n = 0
    stubFetch(() => (n++ === 0 ? json({}, 502) : new Promise<Response>(() => {})))
    renderEvents()
    expect(await screen.findByText(/Failed to load history/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))
    await waitFor(() => expect(calls).toHaveLength(2))
    expect(screen.queryByText(/Failed to load history/)).toBeNull()
  })

  it('ignores a stale request that fails after the filters changed', async () => {
    const pending: Array<{ res: (r: Response) => void; rej: (e: Error) => void }> = []
    stubFetch(() => new Promise<Response>((res, rej) => { pending.push({ res, rej }) }))
    renderEvents()
    await waitFor(() => expect(calls).toHaveLength(1))
    fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'failed' } })
    await waitFor(() => expect(calls).toHaveLength(2))
    expect(calls[0].signal!.aborted).toBe(true)
    await act(async () => { pending[0].rej(new Error('aborted by newer request')) })
    expect(screen.queryByText(/aborted by newer request/)).toBeNull()
    expect(screen.getByText('Loading history…')).toBeTruthy()
    await act(async () => { pending[1].res(json({ ...page1, nextCursor: undefined })) })
    expect(await screen.findByText('t1')).toBeTruthy()
  })

  it('does not show a request failure that arrives after the page left', async () => {
    const pending: Array<(e: Error) => void> = []
    stubFetch(() => new Promise<Response>((_, rej) => { pending.push(rej) }))
    const { unmount } = renderEvents()
    await waitFor(() => expect(calls).toHaveLength(1))
    unmount()
    await act(async () => { pending[0](new Error('late')) })
    expect(screen.queryByText(/late/)).toBeNull()
  })

  it('stays out of the way while a custom range is incomplete', async () => {
    stubFetch(() => json(page1))
    renderEvents('/history?range=custom')
    expect(await screen.findByText(/Pick a start time/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /refresh/i })).toBeEnabled()
    expect(screen.queryByText('Loading history…')).toBeNull()
    expect(calls).toHaveLength(0)
  })
})

describe('HistoryEvents filters', () => {
  it('a preset is kept in the URL and changes the requested range', async () => {
    stubFetch(() => json({ ...page1, nextCursor: undefined }))
    renderEvents()
    await screen.findByText('t1')
    fireEvent.click(screen.getByRole('radio', { name: '7 days' }))
    await waitFor(() => expect(calls).toHaveLength(2))
    expect(last().get('since')).toBe(new Date(NOW - 7 * 86400_000).toISOString())
    expect(screen.getByTestId('loc').textContent).toBe('?range=7d')
    expect(screen.getByRole('radio', { name: '7 days' }).getAttribute('aria-checked')).toBe('true')
  })

  it('picking a range moves the end of the range to now', async () => {
    stubFetch(() => json({ ...page1, nextCursor: undefined }))
    renderEvents()
    await screen.findByText('t1')
    vi.mocked(Date.now).mockReturnValue(NOW + 3600_000)
    fireEvent.click(screen.getByRole('radio', { name: '24 hours' }))
    await waitFor(() => expect(calls).toHaveLength(2))
    expect(last().get('since')).toBe(new Date(NOW + 3600_000 - 86400_000).toISOString())
  })

  it('Refresh moves the range to now and asks again', async () => {
    stubFetch(() => json({ ...page1, nextCursor: undefined }))
    renderEvents()
    await screen.findByText('t1')
    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))
    await waitFor(() => expect(calls).toHaveLength(2))
    vi.mocked(Date.now).mockReturnValue(NOW + 60_000)
    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))
    await waitFor(() => expect(calls).toHaveLength(3))
    expect(last().get('since')).toBe(new Date(NOW + 60_000 - 86400_000).toISOString())
  })

  it('Custom starts with the last six hours, ending now', async () => {
    stubFetch(() => json({ ...page1, nextCursor: undefined }))
    renderEvents()
    await screen.findByText('t1')
    fireEvent.click(screen.getByRole('radio', { name: 'Custom' }))
    const from = isoToLocalInput(NOW - 6 * 3600_000)
    const to = isoToLocalInput(NOW)
    expect((await screen.findByLabelText('From') as HTMLInputElement).value).toBe(from)
    expect((screen.getByLabelText(/^To/) as HTMLInputElement).value).toBe(to)
    const loc = new URLSearchParams(screen.getByTestId('loc').textContent!)
    expect(loc.get('range')).toBe('custom')
    expect(loc.get('from')).toBe(from)
    expect(loc.get('to')).toBe(to)
    await waitFor(() => expect(last().get('since')).toBe(new Date(from).toISOString()))
  })

  it('Custom keeps a start that is already chosen', async () => {
    stubFetch(() => json({ ...page1, nextCursor: undefined }))
    renderEvents('/history?from=2026-12-01T01:00&to=2026-12-01T06:00')
    await screen.findByText('t1')
    fireEvent.click(screen.getByRole('radio', { name: 'Custom' }))
    await waitFor(() => expect(last().get('since')).toBe(new Date('2026-12-01T01:00').toISOString()))
    expect((screen.getByLabelText('From') as HTMLInputElement).value).toBe('2026-12-01T01:00')
    expect((screen.getByLabelText(/^To/) as HTMLInputElement).value).toBe('2026-12-01T06:00')
  })

  it('typing a custom start and end and applying sends them', async () => {
    stubFetch(() => json({ ...page1, nextCursor: undefined }))
    renderEvents('/history?range=custom&from=2026-12-01T01:00&to=2026-12-01T06:00')
    await screen.findByText('t1')
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-01T02:00' } })
    fireEvent.change(screen.getByLabelText(/^To/), { target: { value: '2026-12-01T05:00' } })
    expect((screen.getByLabelText('From') as HTMLInputElement).value).toBe('2026-12-01T02:00')
    expect((screen.getByLabelText(/^To/) as HTMLInputElement).value).toBe('2026-12-01T05:00')
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(last().get('since')).toBe(new Date('2026-12-01T02:00').toISOString()))
    expect(last().get('until')).toBe(new Date('2026-12-01T05:00').toISOString())
  })

  it('Apply trims knight and chain, and does not submit the page', async () => {
    stubFetch(() => json({ ...page1, nextCursor: undefined }))
    renderEvents()
    await screen.findByText('t1')
    fireEvent.change(screen.getByLabelText('Knight'), { target: { value: '  kay ' } })
    fireEvent.change(screen.getByLabelText('Chain'), { target: { value: ' nightly  ' } })
    expect((screen.getByLabelText('Knight') as HTMLInputElement).value).toBe('  kay ')
    const proceed = fireEvent.submit(screen.getByRole('button', { name: 'Apply' }).closest('form')!)
    expect(proceed).toBe(false)
    await waitFor(() => expect(last().get('chain')).toBe('nightly'))
    expect(last().get('knight')).toBe('kay')
  })

  it('the inputs follow the URL when it changes elsewhere', async () => {
    stubFetch(() => json({ ...page1, nextCursor: undefined }))
    renderEvents('/history?knight=aa&chain=bb&range=custom&from=2026-12-01T01:00&to=2026-12-01T06:00')
    await screen.findByText('t1')
    fireEvent.click(screen.getByRole('link', { name: 'go' }))
    await waitFor(() => expect((screen.getByLabelText('Knight') as HTMLInputElement).value).toBe('zz'))
    expect((screen.getByLabelText('Chain') as HTMLInputElement).value).toBe('yy')
    // the range was dropped from the URL with the rest, so the date inputs are gone and the default range applies
    expect(screen.queryByLabelText('From')).toBeNull()
  })

  it('date inputs follow the URL', async () => {
    stubFetch(() => json({ ...page1, nextCursor: undefined }))
    function Jump() {
      return <Link to="/history?range=custom&from=2026-12-01T03:00&to=2026-12-01T04:00">jump</Link>
    }
    render(<MemoryRouter initialEntries={['/history?range=custom&from=2026-12-01T01:00&to=2026-12-01T06:00']}><HistoryEvents /><Jump /></MemoryRouter>)
    await screen.findByText('t1')
    fireEvent.click(screen.getByRole('link', { name: 'jump' }))
    await waitFor(() => expect((screen.getByLabelText('From') as HTMLInputElement).value).toBe('2026-12-01T03:00'))
    expect((screen.getByLabelText(/^To/) as HTMLInputElement).value).toBe('2026-12-01T04:00')
  })

  it('kinds can be switched off and on again; all three is the default', async () => {
    stubFetch(() => json({ ...page1, nextCursor: undefined }))
    renderEvents()
    await screen.findByText('t1')
    fireEvent.click(screen.getByLabelText('Dead letters'))
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('?kinds=run%2Ctask'))
    fireEvent.click(screen.getByLabelText('Runs'))
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('?kinds=task'))
    expect(last().get('kinds')).toBe('task')
    fireEvent.click(screen.getByLabelText('Dead letters'))
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('?kinds=task%2Cdead-letter'))
    fireEvent.click(screen.getByLabelText('Runs'))
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe(''))
  })

  it('switching the last kind off does nothing', async () => {
    stubFetch(() => json({ ...page1, nextCursor: undefined }))
    renderEvents('/history?kinds=task')
    await screen.findByText('t1')
    fireEvent.click(screen.getByLabelText('Tasks'))
    expect(screen.getByTestId('loc').textContent).toBe('?kinds=task')
    expect((screen.getByLabelText('Tasks') as HTMLInputElement).checked).toBe(true)
    expect(calls).toHaveLength(1)
  })

  it('switching the missing kind back on returns to the default URL', async () => {
    stubFetch(() => json({ ...page1, nextCursor: undefined }))
    renderEvents('/history?kinds=run,task')
    await screen.findByText('t1')
    fireEvent.click(screen.getByLabelText('Dead letters'))
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe(''))
    await waitFor(() => expect(last().get('kinds')).toBeNull())
  })

  it('kinds come back in a fixed order whichever is switched on first', async () => {
    stubFetch(() => json({ ...page1, nextCursor: undefined }))
    renderEvents('/history?kinds=dead-letter')
    await screen.findByText('t1')
    fireEvent.click(screen.getByLabelText('Runs'))
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('?kinds=run%2Cdead-letter'))
  })
})

describe('HistoryEvents paging', () => {
  it('shows Loading… and disables the button while the next page is coming, then clears an earlier error', async () => {
    let more = 0
    const pending: Array<(r: Response) => void> = []
    stubFetch((u) => {
      if (!u.includes('cursor=c2')) return json(page1)
      return more++ === 0 ? new Response("boom-more", { status: 502 }) : new Promise<Response>((res) => { pending.push(res) })
    })
    renderEvents()
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    expect((await screen.findAllByText(/boom-more/)).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    const busy = await screen.findByRole('button', { name: 'Loading…' })
    expect(busy).toBeDisabled()
    expect(screen.queryAllByText(/boom-more/)).toHaveLength(0)
    expect(params(2).get('cursor')).toBe('c2')
    await act(async () => { pending[0](json(page2)) })
    expect(await screen.findByText('d1')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Loading…|Load more/ })).toBeNull()
    expect(screen.getByText('End of the range.')).toBeTruthy()
  })

  it('sends the same filters and the cursor, with the abort signal', async () => {
    stubFetch((u) => json(u.includes('cursor=c2') ? page2 : page1))
    renderEvents('/history?knight=kay&outcome=failed')
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    await screen.findByText('d1')
    expect(params(1).get('cursor')).toBe('c2')
    expect(params(1).get('knight')).toBe('kay')
    expect(params(1).get('outcome')).toBe('failed')
    expect(params(1).get('limit')).toBe('50')
    expect(params(1).get('since')).toBe(params(0).get('since'))
    expect(calls[1].signal).toBeTruthy()
  })

  it('keeps offering more while the server returns a cursor', async () => {
    stubFetch((u) => json(u.includes('cursor=c3') ? { ...page2, events: [{ kind: 'run', id: 'rt/r9', time: '2026-12-01T07:00:00Z' }] }
      : u.includes('cursor=c2') ? { ...page2, nextCursor: 'c3' } : page1))
    renderEvents()
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    await screen.findByText('d1')
    expect(screen.getByRole('button', { name: 'Load more' })).toBeEnabled()
    expect(screen.queryByText('End of the range.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await screen.findByText('rt/r9')
    expect(params(2).get('cursor')).toBe('c3')
    expect(screen.getByText('End of the range.')).toBeTruthy()
  })

  it('a page without events adds nothing', async () => {
    stubFetch((u) => json(u.includes('cursor=c2') ? { oldest: OLDEST } : page1))
    renderEvents()
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(calls).toHaveLength(2))
    await screen.findByText('End of the range.')
    expect(screen.getAllByRole('row')).toHaveLength(3)
  })

  it('keeps one note per unreadable kind across pages', async () => {
    stubFetch((u) => json(u.includes('cursor=c2')
      ? { ...page2, errors: [{ kind: 'dead-letter', error: 'again' }, { kind: 'task', error: 'task down' }] }
      : { ...page1, errors: [{ kind: 'dead-letter', error: 'first' }] }))
    renderEvents()
    expect((await screen.findAllByRole('alert'))).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await screen.findByText('d1')
    const alerts = screen.getAllByRole('alert').map((a) => a.textContent)
    expect(alerts).toEqual([
      'Dead letters could not be read (first); the rows below are missing them.',
      'Tasks could not be read (task down); the rows below are missing them.',
    ])
  })

  it('keeps the earlier notes when the next page has none', async () => {
    stubFetch((u) => json(u.includes('cursor=c2') ? page2 : { ...page1, errors: [{ kind: 'dead-letter', error: 'first' }] }))
    renderEvents()
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await screen.findByText('d1')
    expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual([
      'Dead letters could not be read (first); the rows below are missing them.',
    ])
  })

  it('shows the notes of the next page when the first page had none', async () => {
    stubFetch((u) => json(u.includes('cursor=c2') ? { ...page2, errors: [{ kind: 'task', error: 'task down' }] } : page1))
    renderEvents()
    await screen.findByRole('button', { name: 'Load more' })
    expect(screen.queryAllByRole('alert')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await screen.findByText('d1')
    expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual([
      'Tasks could not be read (task down); the rows below are missing them.',
    ])
  })

  it('ignores a next page that arrives after the filters changed', async () => {
    const pending: Array<(r: Response) => void> = []
    stubFetch((u) => (u.includes('cursor=c2') ? new Promise<Response>((res) => { pending.push(res) }) : json({ ...page1, nextCursor: u.includes('outcome') ? undefined : 'c2' })))
    renderEvents()
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(calls).toHaveLength(2))
    fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'failed' } })
    await screen.findByText('End of the range.')
    await act(async () => { pending[0](json(page2)) })
    expect(screen.queryByText('d1')).toBeNull()
    expect(screen.getByText('End of the range.')).toBeTruthy()
  })

  it('ignores a failed next page after the filters changed', async () => {
    const pending: Array<(e: Error) => void> = []
    stubFetch((u) => (u.includes('cursor=c2') ? new Promise<Response>((_, rej) => { pending.push(rej) }) : json({ ...page1, nextCursor: u.includes('outcome') ? undefined : 'c2' })))
    renderEvents()
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(calls).toHaveLength(2))
    fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'failed' } })
    await screen.findByText('End of the range.')
    await act(async () => { pending[0](new Error('stale failure')) })
    expect(screen.queryByText(/stale failure/)).toBeNull()
  })

  it('a stale next page finishing does not end the loading of the new request', async () => {
    const pending: Array<(r: Response) => void> = []
    stubFetch((u) => {
      if (u.includes('cursor=c2')) return new Promise<Response>((res) => { pending.push(res) })
      if (u.includes('outcome')) return new Promise<Response>(() => {})
      return json(page1)
    })
    renderEvents()
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    await screen.findByRole('button', { name: 'Loading…' })
    fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'failed' } })
    await waitFor(() => expect(calls).toHaveLength(3))
    await act(async () => { pending[0](json(page2)) })
    expect(screen.getByText('Loading history…')).toBeTruthy()
  })

  it('hides Load more after a failed first page', async () => {
    stubFetch(() => json({}, 502))
    renderEvents()
    await screen.findByText(/Failed to load history/)
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
    expect(screen.queryByText('End of the range.')).toBeNull()
  })
})

describe('HistoryEvents empty states', () => {
  it('does not claim the end of the range when no row is shown', async () => {
    stubFetch(() => json({ events: [], oldest: OLDEST }))
    renderEvents()
    await screen.findByText('Nothing in this range')
    expect(screen.queryByText('End of the range.')).toBeNull()
  })

  it('tells the user to load more when this page has no matching row but more exist', async () => {
    stubFetch(() => json(page2.events.length ? { ...page2, nextCursor: 'c2' } : page2))
    renderEvents('/history?table=zzz')
    expect(await screen.findByText('No rows match on this page; load more to keep looking.')).toBeTruthy()
  })

  it('a failed next page error goes away when the range is refreshed', async () => {
    stubFetch((u) => (u.includes('cursor=c2') ? new Response('boom-more', { status: 502 }) : json(page1)))
    renderEvents()
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    expect((await screen.findAllByText(/boom-more/)).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))
    await waitFor(() => expect(screen.queryAllByText(/boom-more/)).toHaveLength(0))
  })
})
