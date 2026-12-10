import type { Meta, StoryObj } from '@storybook/react'
import { TriggerTrends, DeadLetterTrends } from './HistoryTrends'
import { stubFetch, type StubReply } from '../test/storyFetch'
import type { Trigger } from '../lib/triggers'

const NOW = Date.UTC(2026, 11, 9, 12)
const DAY = 86400
const t0 = Math.floor(NOW / 1000) - 3 * DAY
const limits = { maxRangeSeconds: 90 * DAY, minStepSeconds: 15, maxStepSeconds: 7 * DAY, maxPoints: 1000 }
const entry = (name: string) => ({ name, description: '', unit: '', available: true })
const index = { configured: true, queries: ['trigger-firings', 'trigger-runs', 'dead-letters-by-reason'].map(entry), limits }
const series = (list: { labels: Record<string, string>; points: number[] }[]): StubReply => ({
  json: {
    query: 'x', unit: '', start: t0, end: t0 + 3 * DAY, step: DAY,
    series: list.map((s) => ({ labels: s.labels, points: s.points.map((v, i) => ({ t: t0 + i * DAY, v })) })),
  },
})

const firings = series([
  { labels: { outcome: 'started' }, points: [2, 3, 1, 4] },
  { labels: { outcome: 'skipped' }, points: [0, 1, 2, 0] },
])
const runs = series([
  { labels: { outcome: 'succeeded' }, points: [2, 2, 1, 3] },
  { labels: { outcome: 'failed' }, points: [0, 1, 0, 1] },
])
const deadLetters = series([
  { labels: { reason: 'timeout' }, points: [1, 0, 2, 1] },
  { labels: { reason: 'nack' }, points: [0, 1, 0, 0] },
])
const noData = series([])

const trigger = { name: 'nightly', namespace: 'ns', table: 'personal', targetKind: 'knight', targetKnight: 'galahad' } as unknown as Trigger

const routes = (reply: Record<string, StubReply>) => ({
  '/api/history': { json: index },
  '/api/history/trigger-firings': reply.firings,
  '/api/history/trigger-runs': reply.runs,
  '/api/history/dead-letters-by-reason': reply.deadLetters,
})

const meta: Meta<typeof TriggerTrends> = {
  title: 'Components/HistoryTrends',
  component: TriggerTrends,
  tags: ['autodocs'],
  args: { trigger, now: NOW },
  decorators: [(Story) => <div className="max-w-3xl"><Story /></div>],
}
export default meta
type Story = StoryObj<typeof TriggerTrends>

/** Firings and run outcomes per day for a trigger. */
export const Data: Story = {
  decorators: [stubFetch(routes({ firings, runs, deadLetters }))],
}

/** The queries are listed but the range has no points. */
export const NoData: Story = {
  decorators: [stubFetch(routes({ firings: noData, runs: noData, deadLetters: noData }))],
}

/** History is not configured (or the metrics are missing): the section renders nothing. */
export const HistoryUnavailable: Story = {
  decorators: [stubFetch({ '/api/history': { status: 503, body: '{"error":"history is not configured"}' } })],
  parameters: { rules: { skip: ['visible-content'], reason: 'The section renders nothing on purpose when history is not configured.' } },
}

/** The charts are waiting for their series. */
export const Loading: Story = {
  decorators: [stubFetch(routes({ firings: 'pending', runs: 'pending', deadLetters: 'pending' }))],
}

/** The series requests fail: each chart says it could not load. */
export const ChartError: Story = {
  decorators: [stubFetch(routes({
    firings: { status: 500, body: '{"error":"boom"}' }, runs: { status: 500, body: '{"error":"boom"}' }, deadLetters: { status: 500, body: '{"error":"boom"}' },
  }))],
}

/** Dead letters per day, by reason. */
export const DeadLetters: Story = {
  render: (args) => <DeadLetterTrends table={args.trigger.table} now={args.now} />,
  decorators: [stubFetch(routes({ firings, runs, deadLetters }))],
}
