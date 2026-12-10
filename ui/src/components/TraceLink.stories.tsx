import type { Meta, StoryObj } from '@storybook/react'
import { TraceLink } from './TraceLink'
import { stubFetch } from '../test/storyFetch'

// The template is passed as a prop; the hook still reads /api/config, so that is stubbed (no network).
const TEMPLATE = 'https://grafana.example.com/explore?traceId={traceId}'
const TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736'

const meta: Meta<typeof TraceLink> = {
  title: 'Components/TraceLink',
  component: TraceLink,
  tags: ['autodocs'],
  decorators: [stubFetch({ '/api/config': { json: {} } })],
  args: { traceUrlTemplate: TEMPLATE, traceId: TRACE_ID },
}
export default meta

type Story = StoryObj<typeof TraceLink>

/** A configured viewer and a valid trace ID. */
export const Default: Story = {}

/** Extra-small text, as used in dense rows. */
export const Small: Story = { args: { size: 'xs' } }

/** No trace ID: renders nothing. */
export const NoTraceId: Story = {
  args: { traceId: undefined },
  parameters: { rules: { skip: ['visible-content'], reason: 'No trace id: the link renders nothing.' } },
}

/** No viewer configured: renders nothing. */
export const NotConfigured: Story = {
  args: { traceUrlTemplate: '' },
  parameters: { rules: { skip: ['visible-content'], reason: 'No trace URL template: the link renders nothing.' } },
}

/** A malformed trace ID (not 32 hex characters): renders nothing. */
export const InvalidTraceId: Story = {
  args: { traceId: 'not-a-trace' },
  parameters: { rules: { skip: ['visible-content'], reason: 'An invalid trace id renders no link.' } },
}

/** Stress: in a narrow, truncating row next to a long label. */
export const NarrowRow: Story = {
  render: (args) => (
    <div className="w-56 flex items-center gap-2 text-sm text-gray-300">
      <span className="truncate">chain-step-with-a-very-long-name-implement-and-review</span>
      <TraceLink {...args} className="shrink-0" />
    </div>
  ),
}
