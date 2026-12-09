import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { KnightTrendsSection } from './KnightTrendsSection'
import { baseKnight, NOW } from '../../test/fixtures/knightDrawer'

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
})
