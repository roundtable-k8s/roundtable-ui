import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, renderHook, screen, waitFor, within, fireEvent } from '@testing-library/react'
import { ChainTrends, SuccessSparkline, useChainSuccess } from './ChainTrends'
import { chainUsageUrl, historyWindow, rangeOptions, USAGE_MAX_RANGE } from '../lib/history'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const limits = { maxRangeSeconds: 90 * 86400, minStepSeconds: 15, maxStepSeconds: 7 * 86400, maxPoints: 1000 }
const entry = (name: string, available: boolean | null = true) => ({ name, description: '', unit: '', available })
const NOW = Date.UTC(2026, 11, 9, 12)
const t0 = Math.floor(NOW / 1000) - 86400

let index: Response
let usage: Response
afterEach(() => { vi.restoreAllMocks() })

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

const serie = (labels: Record<string, string>, v: number) => ({ labels, points: [{ t: t0, v }] })
const hist = (series: unknown[]) => json({ query: 'x', unit: '', start: 0, end: 1, step: 86400, series })
const never = () => new Promise<Response>(() => {})
/** Route fetches by query name; a query without a handler gets an empty series list. */
function route(handlers: Record<string, () => Promise<Response>>) {
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    if (url === '/api/history') return Promise.resolve(index.clone())
    if (url.startsWith('/api/usage')) return Promise.resolve(usage.clone())
    const q = decodeURIComponent(url.slice('/api/history/'.length).split('?')[0])
    return (handlers[q] ?? (() => Promise.resolve(hist([]))))()
  }))
}
const fig = (title: string) => within(screen.getByTestId(`trend-${title}`))
const limits30 = { ...limits, maxRangeSeconds: 30 * 86400 }
const tzName = () => Intl.DateTimeFormat().resolvedOptions().timeZone

describe('ChainTrends mutation guards', () => {
  it('formats counts, durations and costs for the user', async () => {
    index = json({ configured: true, queries: allQueries, limits })
    usage = json({ rows: [{ ...usageRows.rows[0], costUSD: 2, runs: 4 }] })
    route({
      'chain-runs': () => Promise.resolve(hist([serie({ chain: 'nightly', status: 'succeeded' }, 3.26)])),
      'chain-step-duration': () => Promise.resolve(json({ query: 'x', unit: 's', start: 0, end: 1, step: 86400, series: [
        { labels: { step: 'build', quantile: '0.5' }, points: [{ t: t0, v: 10.26 }] },
        { labels: { step: 'build', quantile: '0.95' }, points: [{ t: t0, v: 90 }] },
      ] })),
    })
    render(<ChainTrends chain="nightly" now={NOW} />)
    expect(await screen.findByRole('img', { name: 'Runs per day, by outcome: succeeded latest 3.3' })).toBeInTheDocument()
    expect(await screen.findByRole('img', { name: 'Step duration p50: build latest 10.3s' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Step duration p95: build latest 1.5m' })).toBeInTheDocument()
    expect(await screen.findByRole('img', { name: 'Cost per day: cost latest $2.00' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Cost per run: per run latest $0.500' })).toBeInTheDocument()
  })
  it('switches to minutes at exactly 60 seconds and to two decimals at exactly $1', async () => {
    index = json({ configured: true, queries: [entry('chain-step-duration')], limits })
    usage = json({ rows: [{ ...usageRows.rows[0], costUSD: 1, runs: 1 }] })
    route({
      'chain-step-duration': () => Promise.resolve(json({ query: 'x', unit: 's', start: 0, end: 1, step: 86400, series: [
        { labels: { step: 'build', quantile: '0.5' }, points: [{ t: t0, v: 60 }] },
        { labels: { step: 'build', quantile: '0.95' }, points: [{ t: t0, v: 59.96 }] },
      ] })),
    })
    render(<ChainTrends chain="nightly" now={NOW} />)
    expect(await screen.findByRole('img', { name: 'Step duration p50: build latest 1m' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Step duration p95: build latest 60s' })).toBeInTheDocument()
    expect(await screen.findByRole('img', { name: 'Cost per day: cost latest $1.00' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Cost per run: per run latest $1.00' })).toBeInTheDocument()
  })
  it('says why a chart is empty: loading, failed, or no data', async () => {
    index = json({ configured: true, queries: allQueries, limits })
    usage = json({ error: 'x' }, 503)
    route({
      'chain-runs': never,
      'chain-noop-runs': () => Promise.resolve(json({ error: 'boom' }, 500)),
    })
    render(<ChainTrends chain="nightly" now={NOW} />)
    await waitFor(() => expect(fig('Runs per day, by outcome').getByText('Loading…')).toBeInTheDocument())
    await waitFor(() => expect(fig('No-op runs per day').getByText('Could not load this chart')).toBeInTheDocument())
    await waitFor(() => expect(fig('Step duration p50').getByText('No data in this range')).toBeInTheDocument())
  })
  it('shows the no-op chart with its own label, and the quantile charts their own quantile', async () => {
    index = json({ configured: true, queries: allQueries, limits })
    usage = json({ error: 'x' }, 503)
    route({
      'chain-noop-runs': () => Promise.resolve(hist([serie({ chain: 'nightly' }, 2)])),
      'chain-step-duration': () => Promise.resolve(json({ query: 'x', unit: 's', start: 0, end: 1, step: 86400, series: [
        { labels: { step: 'build', quantile: '0.5' }, points: [{ t: t0, v: 10 }] },
        { labels: { step: 'build', quantile: '0.95' }, points: [{ t: t0, v: 30 }] },
      ] })),
    })
    render(<ChainTrends chain="nightly" now={NOW} />)
    expect(await screen.findByRole('img', { name: 'No-op runs per day: no-op latest 2' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Step duration p50: build latest 10s' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Step duration p95: build latest 30s' })).toBeInTheDocument()
  })
  it.each([
    ['chain-runs', 'Runs per day, by outcome'],
    ['chain-noop-runs', 'No-op runs per day'],
    ['chain-step-duration', 'Step duration p50'],
  ])('shows only the %s chart when only that query is listed', async (name, title) => {
    index = json({ configured: true, queries: [entry(name)], limits })
    usage = json({ error: 'x' }, 503)
    route({})
    render(<ChainTrends chain="nightly" now={NOW} />)
    expect(await screen.findByText(title)).toBeInTheDocument()
    const titles = ['Runs per day, by outcome', 'No-op runs per day', 'Step duration p50', 'Step duration p95']
    const shown = titles.filter((t) => screen.queryByText(t))
    expect(shown).toEqual(name === 'chain-step-duration' ? ['Step duration p50', 'Step duration p95'] : [title])
    expect(screen.queryByText('Cost per day')).toBeNull()
    expect(urls().filter((u) => u.startsWith('/api/history/')).every((u) => u.startsWith(`/api/history/${name}?`))).toBe(true)
  })
  it('renders nothing while usage is still loading and history is missing', async () => {
    index = json({ error: 'x' }, 503)
    vi.stubGlobal('fetch', vi.fn((url: string) => (url === '/api/history' ? Promise.resolve(index.clone()) : never())))
    const { container } = render(<ChainTrends chain="nightly" now={NOW} />)
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/usage'))).toBe(true))
    expect(container).toBeEmptyDOMElement()
  })
  it('offers 7 days and the server maximum, not 24 hours, and follows the picked range', async () => {
    index = json({ configured: true, queries: allQueries, limits })
    usage = json(usageRows)
    render(<ChainTrends chain="nightly" now={NOW} />)
    const seven = await screen.findByRole('radio', { name: '7 days' })
    expect(seven).toHaveAttribute('aria-checked', 'true')
    expect(screen.queryByRole('radio', { name: '24 hours' })).toBeNull()
    const ninety = await screen.findByRole('radio', { name: '90 days' })
    const opts = rangeOptions(limits)
    const win7 = historyWindow(opts[1], NOW, limits, true)
    await waitFor(() => expect(urls()).toContain(chainUsageUrl(win7, 'nightly', undefined, tzName())))
    expect(urls().some((u) => u.startsWith('/api/history/chain-runs?') && u.includes(`step=${win7.step}`) && u.includes(`start=${win7.start}`) && u.includes(`end=${win7.end}`))).toBe(true)
    expect(win7.step).toBe(86400)
    expect(screen.queryByText(/Cost charts show only the last 30 days/)).toBeNull()
    fireEvent.click(ninety)
    expect(screen.getByRole('radio', { name: '90 days' })).toHaveAttribute('aria-checked', 'true')
    const win90 = historyWindow(opts[2], NOW, limits, true)
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/history/chain-runs?') && u.includes(`start=${win90.start}`))).toBe(true))
    expect(urls()).toContain(chainUsageUrl(win90, 'nightly', undefined, tzName()))
    expect(await screen.findByText(/Cost charts show only the last 30 days/)).toBeInTheDocument()
  })
  it('recomputes the window when now changes', async () => {
    index = json({ configured: true, queries: allQueries, limits })
    usage = json(usageRows)
    const { rerender } = render(<ChainTrends chain="nightly" now={NOW} />)
    await screen.findByText('Cost per day')
    const later = NOW + 3 * 86400 * 1000
    rerender(<ChainTrends chain="nightly" now={later} />)
    const w = historyWindow(rangeOptions(limits)[1], later, limits, true)
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/history/chain-runs?') && u.includes(`end=${w.end}`))).toBe(true))
  })
  it('does not show the 30-day note for a range of exactly 30 days', async () => {
    index = json({ configured: true, queries: allQueries, limits: limits30 })
    usage = json(usageRows)
    render(<ChainTrends chain="nightly" now={NOW} />)
    fireEvent.click(await screen.findByRole('radio', { name: '30 days' }))
    const w = historyWindow(rangeOptions(limits30)[2], NOW, limits30, true)
    // Only meaningful when the window is exactly 30 days (any time zone without a DST change in it).
    expect(w.to - w.from).toBe(USAGE_MAX_RANGE)
    await screen.findByText('Cost per day')
    expect(screen.queryByText(/Cost charts show only the last 30 days/)).toBeNull()
  })
  it('leaves the time zone out of the usage query when it cannot be read', async () => {
    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation((() => { throw new Error('no tz') }) as unknown as typeof Intl.DateTimeFormat)
    index = json({ configured: true, queries: allQueries, limits })
    usage = json(usageRows)
    render(<ChainTrends chain="nightly" now={NOW} />)
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/usage'))).toBe(true))
    expect(urls().filter((u) => u.startsWith('/api/usage')).every((u) => !u.includes('tz='))).toBe(true)
  })
  it('sends the time zone with the usage query', async () => {
    index = json({ configured: true, queries: allQueries, limits })
    usage = json(usageRows)
    render(<ChainTrends chain="nightly" now={NOW} />)
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/usage?') && u.includes(`tz=${encodeURIComponent(tzName())}`))).toBe(true))
  })
})

describe('SuccessSparkline drawing', () => {
  const D = 86400
  it('maps points to the 80x18 box, 1px inset vertically', () => {
    render(<SuccessSparkline chain="n" step={D} points={[{ t: D, v: 1 }, { t: 2 * D, v: 0.5 }, { t: 3 * D, v: 0 }]} />)
    const svg = screen.getByTestId('success-sparkline')
    expect(svg).toHaveAttribute('viewBox', '0 0 80 18')
    expect(svg.querySelector('title')?.textContent).toBe('Success rate, latest 0%')
    expect(svg.querySelector('path')).toHaveAttribute('d', 'M0.0 1.0 L40.0 9.0 L80.0 17.0')
    expect(svg.querySelector('circle')).toBeNull()
  })
  it('puts the latest rate in the tooltip', () => {
    render(<SuccessSparkline chain="n" step={D} points={[{ t: 0, v: 1 }, { t: D, v: 0.5 }]} />)
    expect(screen.getByTestId('success-sparkline').querySelector('title')?.textContent).toBe('Success rate, latest 50%')
  })
  it('draws a lone point as a dot in the middle', () => {
    render(<SuccessSparkline chain="n" step={D} points={[{ t: 5 * D, v: 0.5 }]} />)
    const c = screen.getByTestId('success-sparkline').querySelector('circle')!
    expect(c).toHaveAttribute('cx', '40')
    expect(c).toHaveAttribute('cy', '9')
    expect(c).toHaveAttribute('r', '1.5')
    expect(screen.getByTestId('success-sparkline').querySelector('path')).toBeNull()
  })
  it('breaks the line at a gap and draws a stranded point as a dot', () => {
    render(<SuccessSparkline chain="n" step={D} points={[{ t: 0, v: 1 }, { t: D, v: 1 }, { t: 4 * D, v: 0.5 }]} />)
    const svg = screen.getByTestId('success-sparkline')
    expect(svg.querySelectorAll('path')).toHaveLength(1)
    expect(svg.querySelector('path')).toHaveAttribute('d', 'M0.0 1.0 L20.0 1.0')
    expect(svg.querySelector('circle')).toHaveAttribute('cx', '80')
  })
  it('rounds the latest rate to a whole percent', () => {
    render(<SuccessSparkline chain="n" step={D} points={[{ t: 0, v: 0.126 }]} />)
    expect(screen.getByRole('img', { name: 'n success rate, latest 13%' })).toBeInTheDocument()
  })
})

describe('useChainSuccess', () => {
  it('reads 7 days of daily chain-runs, minus no-op runs, as success rates', async () => {
    index = json({ configured: true, queries: allQueries, limits })
    route({
      'chain-runs': () => Promise.resolve(hist([serie({ chain: 'nightly', status: 'succeeded' }, 4), serie({ chain: 'nightly', status: 'failed' }, 1)])),
      'chain-noop-runs': () => Promise.resolve(hist([serie({ chain: 'nightly' }, 3)])),
    })
    const { result } = renderHook(() => useChainSuccess(NOW, 'tbl'))
    expect(result.current.step).toBe(86400)
    expect(result.current.rates.size).toBe(0)
    const w = historyWindow(rangeOptions(limits)[1], NOW, limits, true)
    await waitFor(() => expect(result.current.rates.get('nightly')).toEqual([{ t: t0 - 86400, v: 1 / 2 }]))
    expect(result.current.step).toBe(w.step)
    const runs = urls().find((u) => u.startsWith('/api/history/chain-runs?'))!
    expect(runs).toContain(`start=${w.start}`)
    expect(runs).toContain(`end=${w.end}`)
    expect(runs).toContain('table=tbl')
    expect(urls().some((u) => u.startsWith('/api/history/chain-noop-runs?') && u.includes('table=tbl'))).toBe(true)
  })
  it('queries nothing when chain-runs is not listed', async () => {
    index = json({ configured: true, queries: [entry('chain-noop-runs')], limits })
    route({})
    const { result } = renderHook(() => useChainSuccess(NOW))
    await waitFor(() => expect(urls()).toContain('/api/history'))
    await new Promise((r) => setTimeout(r, 20))
    expect(urls().filter((u) => u.startsWith('/api/history/'))).toEqual([])
    expect(result.current.rates.size).toBe(0)
  })
  it('does not fetch no-op runs when that query is not listed', async () => {
    index = json({ configured: true, queries: [entry('chain-runs')], limits })
    route({ 'chain-runs': () => Promise.resolve(hist([serie({ chain: 'nightly', status: 'succeeded' }, 4)])) })
    const { result } = renderHook(() => useChainSuccess(NOW))
    await waitFor(() => expect(result.current.rates.get('nightly')).toBeDefined())
    expect(urls().some((u) => u.startsWith('/api/history/chain-noop-runs'))).toBe(false)
  })
})
