import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { RunsPage } from './Runs'

const runs = [
  { run: 'r1', chain: 'nightly', namespace: 'rt', phase: 'Running', source: 'gateway', ageSeconds: 7200, runningSeconds: 300 },
  { run: 'r2', chain: 'pickup-chain', namespace: 'rt', phase: 'Succeeded', source: 'pickup', ageSeconds: 90, issue: { repo: 'acme/app', number: 12 } },
  { run: 'r3', chain: 'bad', namespace: 'rt', phase: 'Failed', source: 'trigger', ageSeconds: 10, issue: { repo: 'evil.com/x/y', number: 3 } },
]

let state: { data: unknown; error: string | null; loading: boolean } = { data: { runs }, error: null, loading: false }
const urls: string[] = []
vi.mock('../hooks/usePolledFetch', () => ({
  usePolledFetch: (url: string) => { urls.push(url); return { ...state, updatedAt: null, refresh: vi.fn() } },
}))
vi.mock('../components/TraceLink', () => ({ TraceLink: () => null }))

afterEach(() => { state = { data: { runs }, error: null, loading: false }; urls.length = 0 })

function Loc() { return <div data-testid="loc">{useLocation().search}</div> }
const renderPage = (url = '/runs') =>
  render(<MemoryRouter initialEntries={[url]}><RunsPage /><Loc /></MemoryRouter>)

describe('RunsPage', () => {
  it('shows runs with age and running time', () => {
    renderPage()
    expect(screen.getByText('running 5m')).toBeTruthy()
    expect(screen.getByText('1m')).toBeTruthy()
  })
  it('links each chain name to its chain page', () => {
    renderPage()
    expect(screen.getByRole('link', { name: 'nightly' }).getAttribute('href')).toBe('/chains?chain=nightly')
    expect(screen.getByRole('link', { name: 'pickup-chain' }).getAttribute('href')).toBe('/chains?chain=pickup-chain')
  })
  it('links pickup issue safely and not invalid repos', () => {
    renderPage()
    const a = screen.getByRole('link', { name: /acme\/app#12/ })
    expect(a.getAttribute('href')).toBe('https://github.com/acme/app/issues/12')
    expect(a.getAttribute('rel')).toContain('noopener')
    expect(screen.queryByRole('link', { name: /evil\.com/ })).toBeNull()
    expect(screen.getByText('evil.com/x/y#3')).toBeTruthy()
  })
  it('source filter changes request and URL', () => {
    renderPage()
    expect(urls.at(-1)).toBe('/api/gateway/runs?source=all&limit=100')
    fireEvent.change(screen.getByLabelText('Source'), { target: { value: 'pickup' } })
    expect(screen.getByTestId('loc').textContent).toBe('?source=pickup')
    expect(urls.at(-1)).toBe('/api/gateway/runs?source=pickup&limit=100')
  })
  it('active only filter', () => {
    renderPage()
    fireEvent.click(screen.getByLabelText('Active only'))
    expect(screen.getByTestId('loc').textContent).toBe('?active=true')
    expect(urls.at(-1)).toContain('active=true')
  })
  it('phase filter narrows rows', () => {
    renderPage('/runs?phase=Failed')
    expect(urls.at(-1)).toContain('phase=Failed')
    expect(screen.queryByText('pickup-chain')).toBeNull()
    expect(screen.getByText('bad')).toBeTruthy()
  })
  it('renders empty and error states', () => {
    state = { data: { runs: [] }, error: null, loading: false }
    const { unmount } = renderPage()
    expect(screen.getByTestId('list-empty')).toBeTruthy()
    unmount()
    state = { data: { runs: [] }, error: 'boom', loading: false }
    renderPage()
    expect(screen.getByText(/Failed to load runs: boom/)).toBeTruthy()
  })
})

describe('RunsPage table and filters', () => {
  const rowOf = (text: string) => screen.getByText(text).closest('tr') as HTMLElement
  const cellsOf = (text: string) => within(rowOf(text)).getAllByRole('cell').map((c) => c.textContent)

  it('names the six columns in order', () => {
    renderPage()
    const table = screen.getByRole('table', { name: 'Runs' })
    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers).toEqual(['Chain', 'Phase', 'Source', 'Age', 'Issue', 'Trace'])
  })

  it('shows the source name as a badge, and a dash when the source is missing', () => {
    state = {
      data: { runs: [
        { run: 'g', chain: 'with-source', phase: 'Succeeded', source: 'gateway', ageSeconds: 5 },
        { run: 'n', chain: 'no-source', ageSeconds: 5 },
      ] },
      error: null,
      loading: false,
    }
    renderPage()
    expect(cellsOf('with-source')[2]).toBe('gateway')
    expect(cellsOf('no-source')[2]).toBe('—')
  })

  it('shows an unknown source by its own name', () => {
    state = { data: { runs: [{ run: 'x', chain: 'odd', source: 'mystery', ageSeconds: 5 }] }, error: null, loading: false }
    renderPage()
    expect(cellsOf('odd')[2]).toBe('mystery')
  })

  it('shows the age of a pending run even when it has a running time', () => {
    state = { data: { runs: [{ run: 'p', chain: 'queued', phase: 'Pending', ageSeconds: 90, runningSeconds: 300 }] }, error: null, loading: false }
    renderPage()
    expect(cellsOf('queued')[3]).toBe('1m')
    expect(screen.queryByText(/running/)).toBeNull()
  })

  it('shows the age of a running run that has no running time', () => {
    state = { data: { runs: [{ run: 'q', chain: 'started', phase: 'Running', ageSeconds: 130 }] }, error: null, loading: false }
    renderPage()
    expect(cellsOf('started')[3]).toBe('2m')
    expect(screen.queryByText(/running/)).toBeNull()
  })

  it('shows a non-integer issue number as the bare repo, with no link', () => {
    state = { data: { runs: [{ run: 'i', chain: 'fractional', phase: 'Succeeded', ageSeconds: 1, issue: { repo: 'acme/app', number: 1.5 } }] }, error: null, loading: false }
    const { container } = renderPage()
    expect(screen.getByText('acme/app')).toBeTruthy()
    expect(screen.queryByRole('link', { name: /acme\/app/ })).toBeNull()
    expect(container.querySelector('a[href=""]')).toBeNull()
  })

  it('lists the source options with All sources first', () => {
    renderPage()
    const select = screen.getByLabelText('Source') as HTMLSelectElement
    expect(select.value).toBe('all')
    const labels = within(select).getAllByRole('option').map((o) => o.textContent)
    expect(labels).toEqual(['All sources', 'gateway', 'trigger', 'pickup'])
  })

  it('lists every phase option after All phases', () => {
    renderPage()
    const labels = within(screen.getByLabelText('Phase')).getAllByRole('option').map((o) => o.textContent)
    expect(labels).toEqual(['All phases', 'Pending', 'Running', 'Succeeded', 'Failed'])
  })

  it('phase filter writes the URL and narrows the rows', () => {
    renderPage()
    fireEvent.change(screen.getByLabelText('Phase'), { target: { value: 'Succeeded' } })
    expect(screen.getByTestId('loc').textContent).toBe('?phase=Succeeded')
    expect(urls.at(-1)).toContain('phase=Succeeded')
    expect(screen.getByText('pickup-chain')).toBeTruthy()
    expect(screen.queryByText('bad')).toBeNull()
  })

  it('unchecking Active only removes the param from the URL', () => {
    renderPage('/runs?active=true')
    const box = screen.getByLabelText('Active only') as HTMLInputElement
    expect(box.checked).toBe(true)
    fireEvent.click(box)
    expect(box.checked).toBe(false)
    expect(screen.getByTestId('loc').textContent).toBe('')
    expect(urls.at(-1)).not.toContain('active')
  })
})
