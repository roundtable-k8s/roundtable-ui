import type { Meta, StoryObj } from '@storybook/react'
import { HistoryPage } from './History'
import { pageStory } from '../test/pageStory'
import type { HistoryEventsResponse } from '../lib/historyEvents'

const meta: Meta<typeof HistoryPage> = {
  title: 'Pages/History',
  component: HistoryPage,
}
export default meta
type Story = StoryObj<typeof HistoryPage>

const OLDEST = { run: '2026-11-27T00:00:00Z', task: '2026-11-20T00:00:00Z', 'dead-letter': '2026-10-28T00:00:00Z' }

const FULL: HistoryEventsResponse = {
  events: [
    { kind: 'run', id: 'rt/pr-pipeline-1', time: '2026-11-27T11:50:00Z', outcome: 'succeeded', chain: 'pr-pipeline', record: { traceId: '0123456789abcdef0123456789abcdef' } },
    { kind: 'task', id: 'task-1', time: '2026-11-27T11:40:00Z', outcome: 'succeeded', knight: 'lancelot', record: { table: 'default', task: { task: 'Review the ingress change' } } },
    { kind: 'dead-letter', id: 'task-2', time: '2026-11-27T11:30:00Z', outcome: 'failed', knight: 'galahad', chain: 'nightly', record: { table: 'default', error: 'rollout timed out after 600s' } },
  ],
  nextCursor: 'next',
  oldest: OLDEST,
  since: '2026-11-26T12:00:00Z',
  until: '2026-11-27T12:00:00Z',
}

const reply = (body: HistoryEventsResponse) => ({ '/api/history/events': { json: body } })

export const Full: Story = pageStory({ state: 'loaded', url: '/history', routes: reply(FULL), expect: ['Review the ingress change', 'lancelot'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/history', routes: reply({ events: [], oldest: OLDEST }) })
export const PartialOneKindUnavailable: Story = pageStory({
  state: 'loaded', url: '/history',
  routes: reply({ ...FULL, nextCursor: undefined, events: FULL.events.filter((e) => e.kind !== 'task'), errors: [{ kind: 'task', error: 'gateway unavailable' }] }),
})
export const RangeBeforeRetention: Story = pageStory({
  state: 'loaded', url: '/history?range=30d',
  routes: reply({ ...FULL, nextCursor: undefined }),
})
export const Loading: Story = pageStory({ state: 'loading', url: '/history', routes: { '/api/history/events': 'pending' } })
export const Error: Story = pageStory({ state: 'error', url: '/history', routes: { '/api/history/events': { status: 502, body: 'Bad Gateway' } }, expect: ['Failed to load history: Bad Gateway'] })
export const RunsTab: Story = pageStory({ state: 'loaded', url: '/history?tab=runs', expect: ['nightly-security-brief-x7k2', 'roundtable-k8s/roundtable-ui#742'] })
export const OvernightTab: Story = pageStory({ state: 'loaded', url: '/history?tab=overnight', expect: ['Runs finished2', 'rollout timed out after 600s'] })
