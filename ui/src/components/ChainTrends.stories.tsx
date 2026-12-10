import type { Meta, StoryObj } from '@storybook/react'
import { ChainTrends, SuccessSparkline } from './ChainTrends'
import { stubFetch, type StubReply, type StubRoutes } from '../test/storyFetch'

const NOW = Date.UTC(2026, 11, 9, 12)
const DAY = 86400
const t0 = Math.floor(NOW / 1000) - 3 * DAY
const limits = { maxRangeSeconds: 90 * DAY, minStepSeconds: 15, maxStepSeconds: 7 * DAY, maxPoints: 1000 }
const entry = (name: string) => ({ name, description: '', unit: '', available: true })
const index = { configured: true, queries: ['chain-runs', 'chain-noop-runs', 'chain-step-duration'].map(entry), limits }
const day = (i: number) => new Date((t0 - (t0 % DAY) + i * DAY) * 1000).toISOString()

const series = (list: { labels: Record<string, string>; points: number[] }[]): StubReply => ({
  json: {
    query: 'x', unit: '', start: t0, end: t0 + 3 * DAY, step: DAY,
    series: list.map((s) => ({ labels: s.labels, points: s.points.map((v, i) => ({ t: t0 + i * DAY, v })) })),
  },
})
const runs = series([
  { labels: { chain: 'nightly', status: 'succeeded' }, points: [3, 4, 2, 3] },
  { labels: { chain: 'nightly', status: 'failed' }, points: [0, 1, 1, 0] },
])
const noop = series([{ labels: { chain: 'nightly' }, points: [1, 0, 2, 1] }])
const steps = series([
  { labels: { step: 'build', quantile: '0.5' }, points: [30, 35, 28, 40] },
  { labels: { step: 'build', quantile: '0.95' }, points: [90, 120, 80, 150] },
])
const noData = series([])
const usage = { json: { rows: [0, 1, 2, 3].map((i) => ({ bucket: day(i), chain: 'nightly', costUSD: 1.5 + i * 0.25, runs: 3 + i })) } }

const routes = (reply: { runs?: StubReply; noop?: StubReply; steps?: StubReply; usage: StubReply; index?: StubReply }): StubRoutes => {
  const all = {
    '/api/history': reply.index ?? { json: index },
    '/api/history/chain-runs': reply.runs,
    '/api/history/chain-noop-runs': reply.noop,
    '/api/history/chain-step-duration': reply.steps,
    '/api/usage': reply.usage,
  }
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined)) as StubRoutes
}
const unavailable: StubReply = { status: 503, body: '{"error":"not available"}' }
const failing: StubReply = { status: 500, body: '{"error":"boom"}' }

const meta: Meta<typeof ChainTrends> = {
  title: 'Components/ChainTrends',
  component: ChainTrends,
  tags: ['autodocs'],
  args: { chain: 'nightly', now: NOW },
  decorators: [(Story) => <div className="max-w-3xl"><Story /></div>],
}
export default meta
type Story = StoryObj<typeof ChainTrends>

/** Runs, no-op runs, step duration and cost for one chain. */
export const Data: Story = {
  decorators: [stubFetch(routes({ runs, noop, steps, usage }))],
}

/** Everything is available but the range has no points. */
export const NoData: Story = {
  decorators: [stubFetch(routes({ runs: noData, noop: noData, steps: noData, usage: { json: { rows: [] } } }))],
}

/** History is missing: only the cost charts, from the usage summary, remain. */
export const HistoryUnavailable: Story = {
  decorators: [stubFetch(routes({ usage, index: unavailable }))],
}

/** The history charts are waiting for their series; cost is still loading too. */
export const Loading: Story = {
  decorators: [stubFetch(routes({ runs: 'pending', noop: 'pending', steps: 'pending', usage: 'pending' }))],
}

/** The history series fail: each chart says it could not load. Usage is unavailable, so no cost charts. */
export const ChartError: Story = {
  decorators: [stubFetch(routes({ runs: failing, noop: failing, steps: failing, usage: unavailable }))],
}

/** The success-rate line of the Chains list. */
export const Sparkline: StoryObj<typeof SuccessSparkline> = {
  render: () => (
    <SuccessSparkline chain="nightly" step={DAY} points={[{ t: 0, v: 1 }, { t: DAY, v: 0.75 }, { t: 2 * DAY, v: 0.9 }]} />
  ),
}
