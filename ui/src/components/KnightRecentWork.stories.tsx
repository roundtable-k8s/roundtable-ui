import type { Meta, StoryObj } from '@storybook/react'
import { KnightRecentWork } from './KnightRecentWork'
import { stubFetch } from '../test/storyFetch'

const meta: Meta<typeof KnightRecentWork> = {
  title: 'Components/KnightRecentWork',
  component: KnightRecentWork,
  tags: ['autodocs'],
  args: { knight: 'galahad' },
  decorators: [(Story) => <div className="max-w-md"><Story /></div>],
}
export default meta
type Story = StoryObj<typeof KnightRecentWork>

const TASKS = '/api/gateway/tasks'
const SCHEDULES = '/api/schedules'
const tasks = [
  { taskId: 'task-0001', status: 'completed', createdAt: '2026-11-20T10:00:00Z', durationMs: 95000, cost: 0.42, traceId: 'a'.repeat(32) },
  { taskId: 'task-0002', status: 'failed', createdAt: '2026-11-20T09:00:00Z', durationMs: 4000 },
  { taskId: 'task-0003', status: 'running', createdAt: '2026-11-20T09:30:00Z' },
]
const schedules = [
  { name: 'nightly-scan', namespace: 'roundtable', cron: '0 2 * * *', timeZone: 'UTC', target: { kind: 'knight', knight: 'galahad' }, suspended: false, nextRunAt: '2026-11-21T02:00:00Z', managedBy: 'user' },
  { name: 'weekly-audit', namespace: 'roundtable', cron: '0 6 * * 1', timeZone: 'UTC', target: { kind: 'knight', knight: 'galahad' }, suspended: true, managedBy: 'user' },
]

export const Default: Story = { decorators: [stubFetch({ [TASKS]: { json: { tasks } }, [SCHEDULES]: { json: { schedules } }, '/api/config': { json: {} } })] }
export const Empty: Story = { decorators: [stubFetch({ [TASKS]: { json: { tasks: [] } }, [SCHEDULES]: { json: { schedules: [] } } })] }
export const Loading: Story = { decorators: [stubFetch({ [TASKS]: 'pending', [SCHEDULES]: 'pending' })] }
export const GatewayNotConfigured: Story = {
  decorators: [stubFetch({ [TASKS]: { status: 503, body: 'gateway not configured' }, [SCHEDULES]: { status: 503, body: 'gateway not configured' } })],
}
export const LongIdsAndManyTasks: Story = {
  decorators: [stubFetch({
    [TASKS]: { json: { tasks: Array.from({ length: 10 }, (_, i) => ({ taskId: `task-${'0123456789abcdef'.repeat(4)}-${i}`, status: 'completed', createdAt: '2026-11-20T10:00:00Z', durationMs: 1000 * (i + 1), cost: 100 + i })) } },
    [SCHEDULES]: { json: { schedules: [{ ...schedules[0], name: 'a-schedule-with-a-really-long-name-that-needs-to-wrap-somewhere', cron: '*/5 0-6,18-23 1,15 * 1-5' }] } },
    '/api/config': { json: {} },
  })],
}
