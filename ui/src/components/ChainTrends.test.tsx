import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { ChainTrends, SuccessSparkline } from './ChainTrends'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const limits = { maxRangeSeconds: 90 * 86400, minStepSeconds: 15, maxStepSeconds: 7 * 86400, maxPoints: 1000 }
const entry = (name: string, available: boolean | null = true) => ({ name, description: '', unit: '', available })
const NOW = Date.UTC(2026, 11, 9, 12)
const t0 = Math.floor(NOW / 1000) - 86400

let index: Response
let usage: Response
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    if (url === '/api/history') return Promise.resolve(index.clone())
    if (url.startsWith('/api/usage')) return Promise.resolve(usage.clone())
    if (url.startsWith('/api/history/chain-step-duration')) return Promise.resolve(json({ query: 'x', unit: 's', start: 0, end: 1, step: 86400, series: [
      { labels: { step: 'build', quantile: '0.5' }, points: [{ t: t0, v: 10 }] },
      { labels: { step: 'build', quantile: '0.95' }, points: [{ t: t0, v: 30 }] },
    ] }))
    return Promise.resolve(json({ query: 'x', unit: '', start: 0, end: 1, step: 86400, series: [
      { labels: { chain: 'nightly', status: 'succeeded' }, points: [{ t: t0, v: 3 }] },
    ] }))
  }))
})
const urls = () => (fetch as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0] as string)
const allQueries = [entry('chain-runs'), entry('chain-noop-runs'), entry('chain-step-duration')]
const usageRows = { rows: [{ bucket: new Date((t0 - (t0 % 86400)) * 1000).toISOString(), group: { chain: 'nightly' }, costUSD: 2, runs: 4 }] }

describe('ChainTrends', () => {
  it('shows runs, step duration and cost for a chain', async () => {
    index = json({ configured: true, queries: allQueries, limits })
    usage = json(usageRows)
    render(<ChainTrends chain="nightly" now={NOW} />)
    expect(await screen.findByText('Runs per day, by outcome')).toBeInTheDocument()
    expect(screen.getByText('Step duration p50')).toBeInTheDocument()
    expect(await screen.findByText('Cost per day')).toBeInTheDocument()
    expect(screen.getByText('Cost per run')).toBeInTheDocument()
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/history/chain-runs?') && u.includes('chain=nightly'))).toBe(true))
    expect(urls().some((u) => u.startsWith('/api/usage?') && u.includes('chain=nightly') && u.includes('groupBy=chain'))).toBe(true)
  })
  it('hides the Prometheus charts when the metrics are missing, keeping cost', async () => {
    index = json({ error: 'history is not configured' }, 503)
    usage = json(usageRows)
    render(<ChainTrends chain="nightly" now={NOW} />)
    expect(await screen.findByText('Cost per day')).toBeInTheDocument()
    expect(screen.queryByText('Runs per day, by outcome')).toBeNull()
    expect(screen.queryByText('Step duration p50')).toBeNull()
  })
  it('hides the cost charts when usage is not available, keeping the rest', async () => {
    index = json({ configured: true, queries: allQueries, limits })
    usage = json({ error: 'usage not available' }, 503)
    render(<ChainTrends chain="nightly" now={NOW} />)
    expect(await screen.findByText('Runs per day, by outcome')).toBeInTheDocument()
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/usage'))).toBe(true))
    expect(screen.queryByText('Cost per day')).toBeNull()
  })
  it('renders nothing when both sources are missing', async () => {
    index = json({ error: 'x' }, 503)
    usage = json({ error: 'usage not available' }, 503)
    const { container } = render(<ChainTrends chain="nightly" now={NOW} />)
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/usage'))).toBe(true))
    expect(container).toBeEmptyDOMElement()
  })
})

describe('SuccessSparkline', () => {
  it('draws a line with the latest rate in its label', () => {
    render(<SuccessSparkline chain="nightly" step={86400} points={[{ t: 0, v: 1 }, { t: 86400, v: 0.5 }]} />)
    expect(screen.getByRole('img', { name: 'nightly success rate, latest 50%' })).toBeInTheDocument()
  })
  it('draws nothing without points', () => {
    const { container } = render(<SuccessSparkline chain="n" step={86400} points={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
