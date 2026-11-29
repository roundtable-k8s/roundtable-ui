import type { Meta, StoryObj } from '@storybook/react'
import { GlanceChips } from './GlanceStrip'
import { glanceItems, type GlanceInput } from '../lib/glance'

// GlanceStrip polls four endpoints; these stories render its chips (GlanceChips) from
// items computed by the same glanceItems() it uses, so no request is made.
const healthy: GlanceInput = {
  health: { status: 'ok', kubernetes: 'connected', nats: 'connected' },
  knights: [{ status: 'online' }, { status: 'online' }],
  deadLetters: { count: 0 },
  schedules: [],
  queues: [],
}

const meta: Meta<typeof GlanceChips> = {
  title: 'Components/GlanceStrip',
  component: GlanceChips,
  tags: ['autodocs'],
}
export default meta

type Story = StoryObj<typeof GlanceChips>

/** Everything healthy collapses into one "All clear" chip. */
export const AllClear: Story = { args: { items: glanceItems(healthy) } }

/** Problems: knights not ready, failed tasks, a failing schedule, NATS reconnecting. */
export const Problems: Story = {
  args: {
    items: glanceItems({
      ...healthy,
      health: { status: 'ok', kubernetes: 'connected', nats: 'reconnecting' },
      knights: [{ status: 'offline' }, { status: 'offline' }, { status: 'online' }],
      deadLetters: { count: 100, capped: true },
      schedules: [{ lastResult: { time: '2026-11-29T06:00:00Z', outcome: 'failed' } }],
    }),
  },
}

/** Nothing has answered yet: every source reads "unknown", never "ok". */
export const Loading: Story = {
  args: {
    items: glanceItems({ health: null, knights: null, deadLetters: { count: 0, loading: true }, schedules: null, queues: null }),
  },
}

/** The API is down: health failed and Kubernetes is unavailable. */
export const ApiDown: Story = {
  args: {
    items: glanceItems({
      ...healthy,
      health: { status: 'degraded', kubernetes: 'unavailable', nats: 'disconnected' },
      deadLetters: { count: 0, error: true },
    }),
  },
}

/** Stress: every chip at once in a narrow column, so the strip wraps. */
export const NarrowWrap: Story = {
  args: Problems.args,
  decorators: [(Story) => <div className="w-56"><Story /></div>],
}
