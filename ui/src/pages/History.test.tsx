import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { HistoryPage } from './History'
import type { HistoryEventsResponse } from '../lib/historyEvents'

const OLDEST = { run: '2026-12-01T00:00:00Z', task: '2026-11-25T00:00:00Z', 'dead-letter': '2026-11-01T00:00:00Z' }
const page1: HistoryEventsResponse = {
  events: [
    { kind: 'run', id: 'rt/r1', time: '2026-12-01T10:00:00Z', outcome: 'succeeded', chain: 'nightly' },
    { kind: 'task', id: 't1', time: '2026-12-01T09:00:00Z', outcome: 'failed', knight: 'lancelot', record: { table: 'a', task: { task: '<b>hi</b>' } } },
  ],
  nextCursor: 'c2',
  oldest: OLDEST,
}
const page2: HistoryEventsResponse = {
  events: [{ kind: 'dead-letter', id: 'd1', time: '2026-12-01T08:00:00Z', outcome: 'failed', knight: 'galahad', record: { table: 'b', error: 'boom' } }],
  oldest: OLDEST,
}

const urls: string[] = []
function stubFetch(fn: (url: string) => HistoryEventsResponse | number) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    // TraceLink's one-shot /api/config is not part of what these tests count.
    if (url.includes('/api/config')) return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    urls.push(url)
    const r = fn(url)
    if (typeof r === 'number') return new Response('nope', { status: r })
    return new Response(JSON.stringify(r), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }))
}
afterEach(() => { vi.unstubAllGlobals(); urls.length = 0 })

function Loc() { return <div data-testid="loc">{useLocation().search}</div> }
const renderPage = (url = '/history') =>
  render(<MemoryRouter initialEntries={[url]}><HistoryPage /><Loc /></MemoryRouter>)

describe('HistoryPage tabs', () => {
  it('shows Events by default and the selected tab in ?tab=', async () => {
    stubFetch(() => page1)
    renderPage()
    expect(await screen.findByText('t1')).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Events' }).getAttribute('aria-selected')).toBe('true')
    expect(urls.some(u => u.includes('/api/gateway/runs'))).toBe(false)
  })

  it('fetches only the selected tab', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input))
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })
    }))
    renderPage('/history?tab=runs&source=trigger')
    expect(await screen.findByRole('heading', { name: 'Runs' })).toBeTruthy()
    expect(urls.length).toBeGreaterThan(0)
    expect(urls.some(u => u.includes('/api/history/events'))).toBe(false)
    expect(screen.getByRole('tab', { name: 'Runs' }).getAttribute('aria-selected')).toBe('true')
  })
})

describe('HistoryPage', () => {
  it('shows a full page with links to detail views and escaped row text', async () => {
    stubFetch(() => page1)
    renderPage()
    expect(await screen.findByText('t1')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'nightly' }).getAttribute('href')).toBe('/chains?chain=nightly')
    expect(screen.getByRole('link', { name: 't1' }).getAttribute('href')).toBe('/running?task=t1')
    expect(screen.getByText('<b>hi</b>')).toBeTruthy()
    expect(new URL(urls[0], 'http://x').searchParams.get('limit')).toBe('50')
  })

  it('pages with the cursor and appends rows', async () => {
    stubFetch((u) => (u.includes('cursor=c2') ? page2 : page1))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('d1')).toBeTruthy()
    expect(screen.getByText('t1')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
    expect(urls).toHaveLength(2)
  })

  it('states the oldest time per kind and warns when the range starts before it', async () => {
    stubFetch(() => ({ ...page1, nextCursor: undefined }))
    renderPage('/history?range=30d')
    const note = await screen.findByTestId('history-retention')
    expect(note.textContent).toMatch(/Oldest shown, per kind/)
    expect(note.textContent).toMatch(/starts before the server keeps/)
  })

  it('does not warn when the range is inside retention', async () => {
    stubFetch(() => ({ ...page1, nextCursor: undefined, oldest: { run: '2000-01-01T00:00:00Z', task: '2000-01-01T00:00:00Z', 'dead-letter': '2000-01-01T00:00:00Z' } }))
    renderPage()
    const note = await screen.findByTestId('history-retention')
    expect(note.textContent).not.toMatch(/starts before/)
  })

  it('shows a partial page with the unavailable kind named', async () => {
    stubFetch(() => ({ ...page1, nextCursor: undefined, errors: [{ kind: 'dead-letter', error: 'gateway unavailable' }] }))
    renderPage()
    expect((await screen.findByRole('alert')).textContent).toMatch(/Dead letters could not be read/)
    expect(screen.getByText('t1')).toBeTruthy()
  })

  it('shows empty, not an error', async () => {
    stubFetch(() => ({ events: [], oldest: OLDEST }))
    renderPage()
    expect(await screen.findByText('Nothing in this range')).toBeTruthy()
  })

  it('shows a load failure', async () => {
    stubFetch(() => 502)
    renderPage()
    expect(await screen.findByText(/Failed to load history/)).toBeTruthy()
  })

  it('outcome and kind filters go to the URL and the request', async () => {
    stubFetch(() => ({ ...page1, nextCursor: undefined }))
    renderPage()
    await screen.findByText('t1')
    fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'failed' } })
    await waitFor(() => expect(urls.at(-1)).toContain('outcome=failed'))
    fireEvent.click(screen.getByLabelText('Dead letters'))
    await waitFor(() => expect(new URL(urls.at(-1)!, 'http://x').searchParams.get('kinds')).toBe('run,task'))
    expect(screen.getByTestId('loc').textContent).toContain('kinds=run%2Ctask')
  })

  it('custom range needs a start', async () => {
    stubFetch(() => page1)
    renderPage('/history?range=custom')
    expect(await screen.findByText(/Pick a start time/)).toBeTruthy()
    expect(urls).toHaveLength(0)
  })

  it('custom range sends since and until', async () => {
    stubFetch(() => page1)
    renderPage('/history?range=custom&from=2026-12-01T01:00&to=2026-12-01T06:00')
    await screen.findByText('t1')
    const p = new URL(urls[0], 'http://x').searchParams
    expect(p.get('since')).toBe(new Date('2026-12-01T01:00').toISOString())
    expect(p.get('until')).toBe(new Date('2026-12-01T06:00').toISOString())
  })

  it('narrows rows to the selected table', async () => {
    stubFetch(() => ({ ...page2, nextCursor: undefined }))
    renderPage('/history?table=zzz')
    expect(await screen.findByText('Nothing in this range')).toBeTruthy()
    expect(screen.queryByText('d1')).toBeNull()
  })

  it('typing into Knight and Chain and applying sends both in the request and the URL', async () => {
    stubFetch(() => ({ ...page1, nextCursor: undefined }))
    renderPage()
    await screen.findByText('t1')
    fireEvent.change(screen.getByLabelText('Knight'), { target: { value: ' lancelot ' } })
    fireEvent.change(screen.getByLabelText('Chain'), { target: { value: 'nightly' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(new URL(urls.at(-1)!, 'http://x').searchParams.get('chain')).toBe('nightly'))
    expect(new URL(urls.at(-1)!, 'http://x').searchParams.get('knight')).toBe('lancelot')
    expect(screen.getByTestId('loc').textContent).toContain('knight=lancelot')
    expect(screen.getByTestId('loc').textContent).toContain('chain=nightly')
  })

  it('Refresh requests the range again', async () => {
    stubFetch(() => ({ ...page1, nextCursor: undefined }))
    renderPage()
    await screen.findByText('t1')
    expect(urls).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))
    await waitFor(() => expect(urls).toHaveLength(2))
  })

  it('a failing Load more shows the error, keeps the rows and keeps the button', async () => {
    stubFetch((u) => (u.includes('cursor=c2') ? 502 : page1))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    expect(await screen.findByText(/502|nope|Failed/)).toBeTruthy()
    expect(screen.getByText('t1')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Load more' })).toBeEnabled()
    expect(urls).toHaveLength(2)
  })
})
