import type { Meta, StoryObj } from '@storybook/react'
import { CostTag } from './CostTag'

const meta: Meta<typeof CostTag> = {
  title: 'Components/CostTag',
  component: CostTag,
  tags: ['autodocs'],
  args: { className: 'text-sm text-white' },
}
export default meta

type Story = StoryObj<typeof CostTag>

/** API-billed cost: the amount alone. */
export const Billed: Story = { args: { costUSD: '1.234567' } }

/** One step run on a subscription: italic amount plus the "notional" chip. */
export const NotionalStep: Story = { args: { costUSD: '0.75', notional: true } }

/** A total that is all subscription-billed. */
export const NotionalTotal: Story = { args: { costUSD: '0.75', notionalUSD: '0.75' } }

/** A total that is partly subscription-billed. */
export const PartlyNotional: Story = { args: { costUSD: '1.20', notionalUSD: '0.25' } }

/** No cost data: a dash, with no tooltip. */
export const Missing: Story = { args: { costUSD: undefined } }

/** Zero and an unparsable value. */
export const ZeroAndInvalid: Story = {
  render: (args) => (
    <div className="flex flex-col gap-2">
      <CostTag {...args} costUSD="0" />
      <CostTag {...args} costUSD="not-a-number" />
    </div>
  ),
}

/** Stress: a large partly notional total in a narrow column. */
export const LargeNarrow: Story = {
  args: { costUSD: '123456.789', notionalUSD: '98765.4321' },
  decorators: [(Story) => <div className="w-32"><Story /></div>],
}
