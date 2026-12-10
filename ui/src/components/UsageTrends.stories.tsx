import type { Meta, StoryObj } from '@storybook/react'
import { UsageTrends } from './UsageTrends'
import { stubFetch } from '../test/storyFetch'
import { USAGE_NOW, usageByKind, usageByKnight, usageByModel, usageEmpty } from '../test/fixtures/usage'

const meta: Meta<typeof UsageTrends> = {
  title: 'Components/UsageTrends',
  component: UsageTrends,
  tags: ['autodocs'],
  args: { now: USAGE_NOW },
  decorators: [(Story) => <div className="max-w-3xl"><Story /></div>],
}
export default meta
type Story = StoryObj<typeof UsageTrends>

const answer = (byKnight: unknown, byModel: unknown, byKind: unknown) => (url: string) =>
  ({ json: url.includes('groupBy=model') ? byModel : url.includes('groupBy=kind') ? byKind : byKnight })

/** The records reach back to 25 February: the two earlier days are a gap, later days without records are zero. */
export const Full: Story = {
  decorators: [stubFetch({ '/api/usage': answer(usageByKnight, usageByModel, usageByKind) })],
}

/** Usage is available but nothing has been recorded yet. */
export const Empty: Story = {
  decorators: [stubFetch({ '/api/usage': answer(usageEmpty, usageEmpty, usageEmpty) })],
}

/** The gateway has no usage route: the section renders nothing. */
export const NotAvailable: Story = {
  parameters: { rules: { skip: ['visible-content'], reason: 'Usage not available: the section renders nothing by design.' } },
  decorators: [stubFetch({ '/api/usage': { status: 503, body: '{"error":"usage not available"}' } })],
}
