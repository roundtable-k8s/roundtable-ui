import type { Meta, StoryObj } from '@storybook/react'
import { KnightEventsPanel, type KnightEvent } from './KnightEventsPanel'
import { stubFetch } from '../test/storyFetch'

const meta: Meta<typeof KnightEventsPanel> = {
  title: 'Components/KnightEventsPanel',
  component: KnightEventsPanel,
  tags: ['autodocs'],
  args: { knight: 'galahad' },
  decorators: [(Story) => <div className="max-w-md"><Story /></div>],
}
export default meta
type Story = StoryObj<typeof KnightEventsPanel>

const URL = '/api/fleet/galahad/events'
const events: KnightEvent[] = [
  { type: 'Warning', reason: 'BackOff', message: 'Back-off restarting failed container knight in pod galahad-7f9c-aaaaa', count: 12, lastTimestamp: '2026-11-20T10:00:00Z' },
  { type: 'Normal', reason: 'Pulled', message: 'Successfully pulled image "ghcr.io/roundtable/knight:latest"', count: 1, lastTimestamp: '2026-11-20T09:55:00Z' },
  { type: 'Normal', reason: 'Started', message: 'Started container knight', count: 3, lastTimestamp: '2026-11-20T09:55:01Z' },
]

export const Default: Story = { decorators: [stubFetch({ [URL]: { json: events } })] }
export const Empty: Story = { decorators: [stubFetch({ [URL]: { json: [] } })] }
export const Loading: Story = { decorators: [stubFetch({ [URL]: 'pending' })] }
export const ErrorState: Story = { decorators: [stubFetch({ [URL]: { status: 500, body: 'events unavailable' } })] }
export const LongMessagesAndMissingTimestamp: Story = {
  decorators: [stubFetch({ [URL]: { json: [
    { type: 'Warning', reason: 'FailedScheduling', message: '0/12 nodes are available: ' + 'insufficient memory, '.repeat(20), count: 250 },
    { type: '', reason: 'AVeryLongReasonNameWithoutAnyBreakOpportunitiesAtAll', message: 'x'.repeat(300), count: 1 },
  ] } })] }
