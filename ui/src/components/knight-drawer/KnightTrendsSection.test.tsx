import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { KnightTrendsSection } from './KnightTrendsSection'
import { baseKnight, NOW } from '../../test/fixtures/knightDrawer'

// Lets pending state updates (the index response) land before asserting that nothing rendered.
const settle = () => act(() => new Promise((r) => setTimeout(r, 20)))

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const limits = { maxRangeSeconds: 90 * 86400, minStepSeconds: 15, maxStepSeconds: 7 * 86400, maxPoints: 1000 }
const entry = (name: string, available: boolean | null = true) => ({ name, description: '', unit: 'seconds', available })
const t0 = Math.floor(NOW / 1000) - 3600
const answer = (query: string) => json({ query, unit: 'seconds', start: 0, end: 1, step: 900, series: [
  { labels: { quantile: '0.5' }, points: [{ t: t0, v: 12 }, { t: t0 + 900, v: 14 }] },
  { labels: { quantile: '0.95' }, points: [{ t: t0, v: 30 }, { t: t0 + 900, v: 33 }] },
] })

let index: Response
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    if (url === '/api/history') return Promise.resolve(index)
    const m = /^\/api\/history\/([^?]+)/.exec(url)
    return Promise.resolve(m ? answer(m[1]) : new Response('{}', { status: 404 }))
  }))
})

describe('KnightTrendsSection', () => {
  it('shows both charts when both queries are listed', async () => {
    index = json({ configured: true, queries: [entry('duration'), entry('queue-wait')], limits })
    render(<KnightTrendsSection knight={baseKnight} now={NOW} />)
    expect(await screen.findByText('Task duration')).toBeInTheDocument()
    expect(screen.getByText('Queue wait')).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByTestId('trend-segment')).toHaveLength(4))
    expect(screen.getByRole('radio', { name: '90 days' })).toBeInTheDocument()
    const urls = (fetch as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0] as string)
    expect(urls.some((u) => u.startsWith('/api/history/duration?') && u.includes('knight=galahad'))).toBe(true)
  })
  it('hides a chart whose query is not listed', async () => {
    index = json({ configured: true, queries: [entry('duration')], limits })
    render(<KnightTrendsSection knight={baseKnight} now={NOW} />)
    expect(await screen.findByText('Task duration')).toBeInTheDocument()
    expect(screen.queryByText('Queue wait')).toBeNull()
  })
  it('hides everything when history is not configured', async () => {
    index = json({ error: 'history is not configured' }, 503)
    const { container } = render(<KnightTrendsSection knight={baseKnight} now={NOW} />)
    await waitFor(() => expect((fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(0))
    expect(container).toBeEmptyDOMElement()
  })
  it('shows an empty chart when the query returns no series', async () => {
    index = json({ configured: true, queries: [entry('duration')], limits })
    ;(fetch as ReturnType<typeof vi.fn>).mockImplementation((url: string) =>
      Promise.resolve(url === '/api/history' ? index : json({ query: 'duration', unit: 'seconds', start: 0, end: 1, step: 900, series: [] })))
    render(<KnightTrendsSection knight={baseKnight} now={NOW} />)
    expect(await screen.findByText('No data in this range')).toBeInTheDocument()
  })
  it('labels the chart axis and the latest values with the formatted seconds', async () => {
    index = json({ configured: true, queries: [entry('duration')], limits })
    render(<KnightTrendsSection knight={baseKnight} now={NOW} />)
    expect(await screen.findByRole('img', { name: 'Task duration: p50 latest 14s, p95 latest 33s' })).toBeInTheDocument()
    expect(screen.getByText('33s')).toBeInTheDocument()
  })
  it('starts on 24 hours and refetches with the 7 day step when 7 days is picked', async () => {
    index = json({ configured: true, queries: [entry('duration')], limits })
    render(<KnightTrendsSection knight={baseKnight} now={NOW} />)
    expect(await screen.findByRole('radio', { name: '24 hours' })).toHaveAttribute('aria-checked', 'true')
    const urls = () => (fetch as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0] as string)
    expect(urls().some((u) => u.startsWith('/api/history/duration?') && u.includes('step=900'))).toBe(true)
    await userEvent.click(screen.getByRole('radio', { name: '7 days' }))
    expect(screen.getByRole('radio', { name: '7 days' })).toHaveAttribute('aria-checked', 'true')
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/history/duration?') && u.includes('step=3600'))).toBe(true))
  })
  it('renders nothing when history is configured but no trend query is listed', async () => {
    index = json({ configured: true, queries: [entry('other')], limits })
    const { container } = render(<KnightTrendsSection knight={baseKnight} now={NOW} />)
    await settle()
    expect((fetch as ReturnType<typeof vi.fn>).mock.calls.some((c) => c[0] === '/api/history')).toBe(true)
    expect(container).toBeEmptyDOMElement()
  })
  it('shows Loading… in each chart while its series is in flight', async () => {
    index = json({ configured: true, queries: [entry('duration'), entry('queue-wait')], limits })
    ;(fetch as ReturnType<typeof vi.fn>).mockImplementation((url: string) =>
      url === '/api/history' ? Promise.resolve(index) : new Promise(() => {}))
    render(<KnightTrendsSection knight={baseKnight} now={NOW} />)
    expect(await screen.findAllByText('Loading…')).toHaveLength(2)
  })
  it('shows Could not load this chart in each chart when its series fails', async () => {
    index = json({ configured: true, queries: [entry('duration'), entry('queue-wait')], limits })
    ;(fetch as ReturnType<typeof vi.fn>).mockImplementation((url: string) =>
      Promise.resolve(url === '/api/history' ? index : json({ error: 'boom' }, 500)))
    render(<KnightTrendsSection knight={baseKnight} now={NOW} />)
    expect(await screen.findAllByText('Could not load this chart')).toHaveLength(2)
  })
  it('shows No data in this range in each chart when both series are empty', async () => {
    index = json({ configured: true, queries: [entry('duration'), entry('queue-wait')], limits })
    ;(fetch as ReturnType<typeof vi.fn>).mockImplementation((url: string) =>
      Promise.resolve(url === '/api/history' ? index : json({ query: 'x', unit: 'seconds', start: 0, end: 1, step: 900, series: [] })))
    render(<KnightTrendsSection knight={baseKnight} now={NOW} />)
    expect(await screen.findAllByText('No data in this range')).toHaveLength(2)
  })
})
