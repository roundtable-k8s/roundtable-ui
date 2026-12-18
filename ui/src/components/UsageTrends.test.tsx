import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { UsageTrends } from './UsageTrends'
import { KnightUsageSection } from './knight-drawer/KnightUsageSection'
import { baseKnight } from '../test/fixtures/knightDrawer'
import { USAGE_NOW, usageByKind, usageByKnight, usageByModel, usageByStatus, usageEmpty } from '../test/fixtures/usage'
import { resetPolledStore } from '../lib/polledStore'
import type { UsageResponse } from '../lib/usage'

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
const unavailable = () => new Response('{"error":"usage not available"}', { status: 503 })
const urls = () => (fetch as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0] as string)

function stub(answer: (url: string) => Response) {
  vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(answer(url))))
}
const full = (url: string) =>
  json(url.includes('groupBy=model') ? usageByModel : url.includes('groupBy=kind') ? usageByKind : url.includes('groupBy=status') ? usageByStatus : usageByKnight)

beforeEach(() => resetPolledStore())

describe('UsageTrends', () => {
  it('shows cost per knight, tokens, model and kind, and the week total', async () => {
    stub(full)
    render(<MemoryRouter><UsageTrends now={USAGE_NOW} /></MemoryRouter>)
    expect(await screen.findByText('Cost per day, by knight')).toBeInTheDocument()
    expect(screen.getByText('Tokens per day, by type')).toBeInTheDocument()
    expect(screen.getByText('Cost per day, by model')).toBeInTheDocument()
    expect(screen.getByText(/by kind of work/)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('usage-summary')).toHaveTextContent('$6.00'))
    expect(screen.getByTestId('usage-summary')).toHaveTextContent('reach back to')
    // The knight that ran one task and scaled to zero is on the chart (and in the token selector).
    expect(screen.getAllByText('galahad').length).toBeGreaterThan(0)
    expect(screen.getByRole('option', { name: 'galahad' })).toBeInTheDocument()
    expect(urls().some((u) => u.includes('groupBy=knight') && u.includes('bucket=day') && u.includes('tz='))).toBe(true)
  })

  it('shows an empty state when there are no records', async () => {
    stub(() => json(usageEmpty))
    render(<MemoryRouter><UsageTrends now={USAGE_NOW} /></MemoryRouter>)
    await waitFor(() => expect(screen.getAllByText('No usage records in this range').length).toBeGreaterThan(0))
    expect(screen.getByTestId('usage-summary')).toHaveTextContent('no records yet')
  })

  it('renders nothing when usage is not available', async () => {
    stub(unavailable)
    const { container } = render(<MemoryRouter><UsageTrends now={USAGE_NOW} /></MemoryRouter>)
    await waitFor(() => expect(urls().length).toBeGreaterThan(0))
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })
})

const trend = (title: string) => within(screen.getByTestId(`trend-${title}`))
const KNIGHT_COST = 'Cost per day, by knight'
const TOKENS = 'Tokens per day, by type'
const MODEL = 'Cost per day, by model'
const KIND = 'Cost per day, by kind of work (task or chain step)'
const DAY_MS = 86400000

const row = (bucket: string, group: Record<string, string>, tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }) =>
  ({ bucket, group, tasks: 1, costUSD: 0, durationMs: 0, turns: 0, toolCalls: 0, tokens })

describe('UsageTrends details', () => {
  it('summarises the cost and the reach of the records, with the scope note after a space', async () => {
    stub(full)
    render(<MemoryRouter><UsageTrends now={USAGE_NOW} /></MemoryRouter>)
    await waitFor(() => expect(screen.getByTestId('usage-summary')).toHaveTextContent('$6.00'))
    const summary = screen.getByTestId('usage-summary')
    expect(summary).toHaveTextContent('over 7 days')
    expect(summary).toHaveTextContent(/\s· work the table ran \(tasks and chain steps\), not desktop or other client sessions/)
    expect(screen.getByRole('radio', { name: '7 days' })).toHaveAttribute('aria-checked', 'true')
  })

  it('shows the loading state while the chart is fetched and the error state when it fails', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
    const { unmount } = render(<MemoryRouter><UsageTrends now={USAGE_NOW} /></MemoryRouter>)
    expect(await trend(KNIGHT_COST).findByText('Loading…')).toBeInTheDocument()
    unmount()

    resetPolledStore()
    stub(() => new Response('{"error":"boom"}', { status: 500 }))
    render(<MemoryRouter><UsageTrends now={USAGE_NOW} /></MemoryRouter>)
    expect(await trend(KNIGHT_COST).findByText('Could not load this chart')).toBeInTheDocument()
  })

  it('formats token counts: plain below 1,000, k below a million, M from a million', async () => {
    const cases: [number, string][] = [[400, '400'], [999, '999'], [1000, '1.0k'], [1500, '1.5k'], [1000000, '1.0M'], [5000000, '5.0M']]
    for (const [cacheRead, label] of cases) {
      resetPolledStore()
      stub(() => json({ oldestRecordAt: usageByKnight.oldestRecordAt, rows: [row('2026-02-27T00:00:00Z', { knight: 'lancelot' }, { input: 0, output: 0, cacheRead, cacheWrite: 0 })] }))
      const { unmount } = render(<MemoryRouter><UsageTrends now={USAGE_NOW} /></MemoryRouter>)
      expect(await trend(TOKENS).findByText(label)).toBeInTheDocument()
      unmount()
    }
  })

  it('starts on the 7-day range and asks for a new window when another range is chosen', async () => {
    stub(full)
    render(<MemoryRouter><UsageTrends now={USAGE_NOW} /></MemoryRouter>)
    await waitFor(() => expect(urls().length).toBeGreaterThan(0))
    const before = new Set(urls())
    fireEvent.click(screen.getByRole('radio', { name: '14 days' }))
    expect(screen.getByTestId('usage-summary')).toHaveTextContent('over 14 days')
    expect(screen.getByRole('radio', { name: '14 days' })).toHaveAttribute('aria-checked', 'true')
    await waitFor(() => expect(urls().some((u) => !before.has(u) && u.includes('groupBy=knight'))).toBe(true))
    const starts = urls().filter((u) => u.includes('groupBy=knight')).map((u) => Date.parse(new URL(u, 'http://x').searchParams.get('start') ?? ''))
    expect(Math.max(...starts) - Math.min(...starts)).toBe(7 * DAY_MS)
  })

  it('keeps the table filter from the URL on every usage request, and sends none when there is no filter', async () => {
    stub(full)
    const { unmount } = render(<MemoryRouter initialEntries={['/?table=alpha']}><UsageTrends now={USAGE_NOW} /></MemoryRouter>)
    await waitFor(() => expect(urls().length).toBeGreaterThan(0))
    expect(urls().every((u) => u.includes('table=alpha'))).toBe(true)
    unmount()

    resetPolledStore()
    vi.unstubAllGlobals()
    stub(full)
    render(<MemoryRouter><UsageTrends now={USAGE_NOW} /></MemoryRouter>)
    await waitFor(() => expect(urls().length).toBeGreaterThan(0))
    expect(urls().some((u) => u.includes('table='))).toBe(false)
  })

  it('draws the model and kind charts from their own requests', async () => {
    stub(full)
    render(<MemoryRouter><UsageTrends now={USAGE_NOW} /></MemoryRouter>)
    expect(await trend(MODEL).findByText('sonnet')).toBeInTheDocument()
    expect(trend(MODEL).getByText('opus')).toBeInTheDocument()
    expect(trend(MODEL).queryByText('none')).not.toBeInTheDocument()
    expect(await trend(KIND).findByText('step')).toBeInTheDocument()
    expect(trend(KIND).getByText('task')).toBeInTheDocument()
    expect(urls().some((u) => u.includes('groupBy=model'))).toBe(true)
    expect(urls().some((u) => u.includes('groupBy=kind'))).toBe(true)
  })

  it('lists the knights in the selector, without the total line, and narrows the tokens to the chosen knight', async () => {
    stub(full)
    render(<MemoryRouter><UsageTrends now={USAGE_NOW} /></MemoryRouter>)
    const select = screen.getByLabelText('Tokens for') as HTMLSelectElement
    await waitFor(() => expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['All knights', 'galahad', 'lancelot']))
    expect(select).toHaveValue('')
    expect(await trend(TOKENS).findByText('2.0k')).toBeInTheDocument()

    fireEvent.change(select, { target: { value: 'galahad' } })
    expect(select).toHaveValue('galahad')
    expect(await trend(TOKENS).findByText('1.0k')).toBeInTheDocument()
  })
})

describe('KnightUsageSection', () => {
  it('shows tasks by outcome for the knight', async () => {
    stub(full)
    render(<KnightUsageSection knight={baseKnight} now={USAGE_NOW} />)
    expect(await screen.findByText('Tasks by outcome')).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByText('Succeeded').length).toBeGreaterThan(0))
    expect(screen.getAllByText('failed').length).toBeGreaterThan(0)
    expect(urls().some((u) => u.includes('knight=galahad') && u.includes('groupBy=status'))).toBe(true)
  })
  it('renders nothing when usage is not available', async () => {
    stub(unavailable)
    const { container } = render(<KnightUsageSection knight={baseKnight} now={USAGE_NOW} />)
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })
  it('shows the day counts per outcome in the chart label', async () => {
    // Records on the last day of the window, so each outcome's latest value is its count that day.
    const lastDay: UsageResponse = {
      oldestRecordAt: '2026-02-25T08:00:00Z',
      rows: [
        { bucket: '2026-03-01T00:00:00Z', group: { knight: 'galahad', status: 'succeeded' }, tasks: 4 },
        { bucket: '2026-03-01T00:00:00Z', group: { knight: 'galahad', status: 'failed' }, tasks: 2 },
      ],
    }
    stub(() => json(lastDay))
    render(<KnightUsageSection knight={baseKnight} now={USAGE_NOW} />)
    expect(await screen.findByRole('img', { name: /Tasks by outcome: .*Succeeded latest 4/ })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /failed latest 2/ })).toBeInTheDocument()
  })
  it('moves the window when the date changes', async () => {
    stub(full)
    const { rerender } = render(<KnightUsageSection knight={baseKnight} now={USAGE_NOW} />)
    await waitFor(() => expect(urls().some((u) => u.includes('groupBy=status'))).toBe(true))
    const before = urls().slice(-1)[0]
    rerender(<KnightUsageSection knight={baseKnight} now={USAGE_NOW + 7 * 86400000} />)
    await waitFor(() => expect(urls().slice(-1)[0]).not.toBe(before))
  })
  it('says the chart is loading while the request is pending', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
    render(<KnightUsageSection knight={baseKnight} now={USAGE_NOW} />)
    expect(await screen.findByText('Loading…')).toBeInTheDocument()
  })
  it('says the chart could not load when the request fails', async () => {
    stub(() => new Response('{"error":"boom"}', { status: 500 }))
    render(<KnightUsageSection knight={baseKnight} now={USAGE_NOW} />)
    expect(await screen.findByText('Could not load this chart')).toBeInTheDocument()
  })
  it('says there are no records when the range is empty', async () => {
    stub(() => json(usageEmpty))
    render(<KnightUsageSection knight={baseKnight} now={USAGE_NOW} />)
    expect(await screen.findByText('No usage records in this range')).toBeInTheDocument()
  })
})
