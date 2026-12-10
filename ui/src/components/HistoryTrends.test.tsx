import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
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
