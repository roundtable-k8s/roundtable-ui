import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { UsageTrends } from './UsageTrends'
import { KnightUsageSection } from './knight-drawer/KnightUsageSection'
import { baseKnight } from '../test/fixtures/knightDrawer'
import { USAGE_NOW, usageByKind, usageByKnight, usageByModel, usageByStatus, usageEmpty } from '../test/fixtures/usage'
import { resetPolledStore } from '../lib/polledStore'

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
})
