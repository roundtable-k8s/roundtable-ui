import type { Meta, StoryObj } from '@storybook/react'
import { QueueSparkline } from './QueueSparkline'
import type { QueueSample, ScaleEvent } from '../lib/queues'

const meta: Meta<typeof QueueSparkline> = {
  title: 'Components/QueueSparkline',
  component: QueueSparkline,
  tags: ['autodocs'],
}
export default meta
type Story = StoryObj<typeof QueueSparkline>

const T0 = Date.parse('2026-11-20T10:00:00Z')
const pendingSeries = [0, 1, 3, 6, 9, 12, 8, 5, 2, 0, 0, 1]
const samples: QueueSample[] = pendingSeries.map((pending, i) => ({
  t: new Date(T0 + i * 15000).toISOString(), pending, ackPending: Math.min(pending, 2), redelivered: 0, waiting: 0,
  replicas: pending > 8 ? 3 : pending > 3 ? 2 : 1, readyReplicas: pending > 8 ? 2 : 1, maxReplicas: 4,
}))
const events: ScaleEvent[] = [
  { t: new Date(T0 + 3 * 15000).toISOString(), direction: 'up', from: 1, to: 2, reason: 'queue depth above target', source: 'keda' },
  { t: new Date(T0 + 8 * 15000).toISOString(), direction: 'down', from: 3, to: 1, reason: 'idle', source: 'hpa' },
]

export const WithScaleEvents: Story = { args: { knight: 'galahad', samples, events } }

export const NoEvents: Story = { args: { knight: 'galahad', samples, events: [] } }

export const CollectingSamples: Story = { args: { knight: 'galahad', samples: samples.slice(0, 1), events: [] } }

export const UnknownQueueDepth: Story = {
  args: { knight: 'galahad', samples: samples.map((s) => ({ ...s, pending: null, ackPending: null })), events },
}

export const FlatZero: Story = {
  args: { knight: 'a-knight-with-a-very-long-name', samples: samples.map((s) => ({ ...s, pending: 0, ackPending: 0, replicas: 0, readyReplicas: 0 })), events: [] },
}
