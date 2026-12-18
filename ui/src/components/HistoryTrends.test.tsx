import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TriggerTrends, DeadLetterTrends } from './HistoryTrends'
import { labelSeries } from '../lib/history'
import type { Trigger } from '../lib/triggers'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const limits = { maxRangeSeconds: 90 * 86400, minStepSeconds: 15, maxStepSeconds: 7 * 86400, maxPoints: 1000 }
const entry = (name: string, available: boolean | null = true) => ({ name, description: '', unit: '', available })
const NOW = Date.UTC(2026, 11, 9, 12)
const t0 = Math.floor(NOW / 1000) - 86400

const trig = (over: Partial<Trigger> = {}) => ({ name: 'nightly', namespace: 'ns', table: 'personal', targetKind: 'knight', targetKnight: 'galahad' as string | undefined, ...over }) as unknown as Trigger

let index: Response
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    if (url === '/api/history') return Promise.resolve(index)
    if (url.startsWith('/api/history/chain-runs')) return Promise.resolve(json({ query: 'x', unit: '', start: 0, end: 1, step: 86400, series: [
      { labels: { chain: 'nightly-chain', status: 'Succeeded' }, points: [{ t: t0, v: 3 }] },
      { labels: { chain: 'nightly-chain', status: 'Failed' }, points: [{ t: t0, v: 1 }] },
    ] }))
    return Promise.resolve(json({ query: 'x', unit: '', start: 0, end: 1, step: 86400, series: [
      { labels: { outcome: 'started' }, points: [{ t: t0, v: 1 }, { t: t0 + 86400, v: 1 }] },
      { labels: { outcome: 'skipped' }, points: [{ t: t0 + 86400, v: 2 }] },
    ] }))
  }))
})
const urls = () => (fetch as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0] as string)

describe('TriggerTrends', () => {
  it('shows firings and run outcomes by trigger for a knight target', async () => {
    index = json({ configured: true, queries: [entry('trigger-firings'), entry('trigger-runs'), entry('chain-runs')], limits })
    render(<TriggerTrends trigger={trig()} now={NOW} />)
    expect(await screen.findByText('Firings per day')).toBeInTheDocument()
    expect(screen.getByText('Run outcomes per day')).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByText('started').length).toBeGreaterThan(0))
    expect(urls().some((u) => u.startsWith('/api/history/trigger-firings?') && u.includes('trigger=nightly') && u.includes('step=86400'))).toBe(true)
    expect(urls().some((u) => u.startsWith('/api/history/trigger-runs?') && u.includes('trigger=nightly'))).toBe(true)
    expect(urls().some((u) => u.startsWith('/api/history/chain-runs'))).toBe(false)
  })
  it('reads run outcomes from the target chain for a chain target', async () => {
    index = json({ configured: true, queries: [entry('trigger-firings'), entry('trigger-runs'), entry('chain-runs')], limits })
    render(<TriggerTrends trigger={trig({ targetKind: 'chain', targetChain: 'nightly-chain' })} now={NOW} />)
    await screen.findByText('Run outcomes per day')
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/history/chain-runs?') && u.includes('chain=nightly-chain'))).toBe(true))
    expect(urls().some((u) => u.startsWith('/api/history/trigger-runs'))).toBe(false)
    await waitFor(() => expect(screen.getAllByText('Succeeded').length).toBeGreaterThan(0))
    expect(screen.getAllByText('Failed').length).toBeGreaterThan(0)
    expect(screen.queryByText('none')).toBeNull()
  })
  it('hides a chart whose metric is missing', async () => {
    index = json({ configured: true, queries: [entry('trigger-firings'), entry('trigger-runs', false)], limits })
    render(<TriggerTrends trigger={trig()} now={NOW} />)
    expect(await screen.findByText('Firings per day')).toBeInTheDocument()
    expect(screen.queryByText('Run outcomes per day')).toBeNull()
  })
  it('renders nothing and no error when history is not configured', async () => {
    index = json({ error: 'history is not configured' }, 503)
    const { container } = render(<TriggerTrends trigger={trig()} now={NOW} />)
    await waitFor(() => expect(urls().length).toBeGreaterThan(0))
    expect(container).toBeEmptyDOMElement()
  })
})

describe('DeadLetterTrends', () => {
  it('shows dead letters by reason', async () => {
    index = json({ configured: true, queries: [entry('dead-letters-by-reason')], limits })
    render(<DeadLetterTrends table="personal" now={NOW} />)
    expect(await screen.findByText('Dead letters per day, by reason')).toBeInTheDocument()
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/history/dead-letters-by-reason?') && u.includes('table=personal'))).toBe(true))
  })
  it('renders nothing when the metrics are missing', async () => {
    index = json({ configured: true, queries: [entry('dead-letters-by-reason', false)], limits })
    const { container } = render(<DeadLetterTrends now={NOW} />)
    await waitFor(() => expect(urls().length).toBeGreaterThan(0))
    expect(container).toBeEmptyDOMElement()
  })
})

describe('labelSeries', () => {
  it('groups by label, sorts, and moves points to the bucket start', () => {
    const out = labelSeries({ query: 'q', unit: '', start: 0, end: 1, step: 100, series: [
      { labels: { outcome: 'b' }, points: [{ t: 200, v: 1 }] },
      { labels: { outcome: 'a' }, points: [{ t: 300, v: 2 }] },
      { labels: {}, points: [{ t: 300, v: 3 }] },
    ] }, 'outcome')
    expect(out.map((s) => s.key)).toEqual(['a', 'b', 'none'])
    expect(out[0].points).toEqual([{ t: 200, v: 2 }])
  })
  it('is empty for no response', () => { expect(labelSeries(null, 'x')).toEqual([]) })
})

// Per-test routing: the index is served as given, and each history query by name.
const served = (index: unknown, routes: Record<string, () => Promise<Response>>) => {
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    if (url === '/api/history') return Promise.resolve(json(index))
    const name = url.slice('/api/history/'.length).split('?')[0]
    return (routes[name] ?? (() => Promise.resolve(json({ error: 'no route' }, 404))))()
  }))
}
const ok = (series: unknown[]) => () => Promise.resolve(json({ query: 'x', unit: '', start: 0, end: 1, step: 86400, series }))
const allOf = (name: string, series: unknown[]) => ({ 'trigger-firings': ok(series), 'trigger-runs': ok(series), 'chain-runs': ok(series), 'dead-letters-by-reason': ok(series), [name]: ok(series) })
const figure = (title: string) => screen.getByTestId(`trend-${title}`)
const startOf = (u: string) => Number(new URL(u, 'http://x').searchParams.get('start'))
const ready = { configured: true, queries: [entry('trigger-firings'), entry('trigger-runs'), entry('chain-runs'), entry('dead-letters-by-reason')], limits }

describe('TriggerTrends chart details', () => {
  it('shows the axis count to one decimal place', async () => {
    served(ready, allOf('trigger-firings', [{ labels: { outcome: 'started' }, points: [{ t: t0, v: 2.5 }] }]))
    render(<TriggerTrends trigger={trig()} now={NOW} />)
    await waitFor(() => expect(within(figure('Firings per day')).getByText('2.5')).toBeInTheDocument())
  })
  it('labels run outcomes by their outcome', async () => {
    served(ready, allOf('trigger-runs', [{ labels: { outcome: 'succeeded' }, points: [{ t: t0, v: 1 }] }]))
    render(<TriggerTrends trigger={trig()} now={NOW} />)
    await waitFor(() => expect(within(figure('Run outcomes per day')).getByText('succeeded')).toBeInTheDocument())
  })
  it('sends the trigger table with every trigger query', async () => {
    served(ready, allOf('x', []))
    render(<TriggerTrends trigger={trig()} now={NOW} />)
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/history/trigger-runs?') && u.includes('table=personal'))).toBe(true))
    expect(urls().some((u) => u.startsWith('/api/history/trigger-firings?') && u.includes('table=personal'))).toBe(true)
  })
  it('reads run outcomes from the trigger for a knight target even when it names a chain', async () => {
    served(ready, allOf('x', []))
    render(<TriggerTrends trigger={trig({ targetKind: 'knight', targetChain: 'nightly-chain' })} now={NOW} />)
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/history/trigger-runs?'))).toBe(true))
    expect(urls().some((u) => u.startsWith('/api/history/chain-runs'))).toBe(false)
  })
  it('reads run outcomes from the trigger for a mission target', async () => {
    served(ready, allOf('x', []))
    render(<TriggerTrends trigger={trig({ targetKind: 'mission' })} now={NOW} />)
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/history/trigger-runs?') && u.includes('trigger=nightly'))).toBe(true))
    expect(urls().some((u) => u.startsWith('/api/history/chain-runs'))).toBe(false)
  })
  it('reads run outcomes from the trigger for a chain target with no chain name', async () => {
    served(ready, allOf('x', []))
    render(<TriggerTrends trigger={trig({ targetKind: 'chain', targetChain: '' })} now={NOW} />)
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/history/trigger-runs?'))).toBe(true))
    expect(urls().some((u) => u.startsWith('/api/history/chain-runs'))).toBe(false)
  })
  it('shows the loading text while a chart loads', async () => {
    served(ready, { 'trigger-firings': () => new Promise<Response>(() => {}), 'trigger-runs': ok([]) })
    render(<TriggerTrends trigger={trig()} now={NOW} />)
    await waitFor(() => expect(within(figure('Firings per day')).getByText('Loading…')).toBeInTheDocument())
  })
  it('shows an error text when a chart fails to load', async () => {
    served(ready, { 'trigger-firings': () => Promise.resolve(new Response('boom', { status: 500 })), 'trigger-runs': ok([]) })
    render(<TriggerTrends trigger={trig()} now={NOW} />)
    await waitFor(() => expect(within(figure('Firings per day')).getByText('Could not load this chart')).toBeInTheDocument())
  })
  it('shows the no-data text for an empty range', async () => {
    served(ready, allOf('x', []))
    render(<TriggerTrends trigger={trig()} now={NOW} />)
    await waitFor(() => expect(within(figure('Firings per day')).getByText('No data in this range')).toBeInTheDocument())
  })
})

describe('DailyTrends range picker', () => {
  const wide = { ...ready, limits: { ...limits, maxRangeSeconds: 90 * 86400 } }
  it('offers the longest range the server reports, and not 24 hours', async () => {
    served(wide, allOf('x', []))
    render(<TriggerTrends trigger={trig()} now={NOW} />)
    expect(await screen.findByRole('radio', { name: '90 days' })).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: '24 hours' })).toBeNull()
  })
  it('selects 7 days by default and the range the user picks', async () => {
    served(wide, allOf('x', []))
    render(<TriggerTrends trigger={trig()} now={NOW} />)
    expect(await screen.findByRole('radio', { name: '7 days' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: '90 days' })).toHaveAttribute('aria-checked', 'false')
    const before = Math.min(...urls().filter((u) => u.startsWith('/api/history/trigger-firings?')).map(startOf))
    await userEvent.click(screen.getByRole('radio', { name: '90 days' }))
    expect(screen.getByRole('radio', { name: '90 days' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: '7 days' })).toHaveAttribute('aria-checked', 'false')
    await waitFor(() => expect(Math.min(...urls().filter((u) => u.startsWith('/api/history/trigger-firings?')).map(startOf))).toBeLessThan(before))
  })
})

describe('DeadLetterTrends details', () => {
  it('labels dead letters by their reason', async () => {
    served(ready, allOf('dead-letters-by-reason', [{ labels: { reason: 'timeout' }, points: [{ t: t0, v: 1 }] }]))
    render(<DeadLetterTrends table="personal" now={NOW} />)
    await waitFor(() => expect(within(figure('Dead letters per day, by reason')).getByText('timeout')).toBeInTheDocument())
  })
})
