import type { Meta, StoryObj } from '@storybook/react'
import { DataTable } from './index'

const meta: Meta<typeof DataTable> = {
  title: 'Primitives/DataTable',
  component: DataTable,
  tags: ['autodocs'],
  args: {
    label: 'Queues',
    columns: [
      { key: 'knight', header: 'Knight' },
      { key: 'pending', header: 'Pending', align: 'right' },
    ],
  },
  decorators: [(Story) => <div className="w-full"><Story /></div>],
  parameters: { layout: 'padded' },
  render: (args) => (
    <DataTable {...args}>
      <tr className="border-b border-roundtable-steel/50 last:border-0">
        <td className="px-4 py-3 text-white">galahad</td>
        <td className="px-4 py-3 text-right tabular-nums text-gray-200">3</td>
      </tr>
    </DataTable>
  ),
}
export default meta
type Story = StoryObj<typeof DataTable>

export const Comfortable: Story = { parameters: { expect: ['galahad', '3'] } }
export const Compact: Story = { parameters: { expect: ['galahad', '3'] }, args: { density: 'compact' } }
export const Tight: Story = { args: { density: 'tight' } }
export const SmallText: Story = { args: { size: 'xs', density: 'compact' } }
export const Frameless: Story = { args: { framed: false, size: 'xs', density: 'tight' } }
export const HiddenHeader: Story = { args: { hideHeader: true } }
export const WithFooter: Story = {
  args: {
    footer: (
      <tr className="border-t border-roundtable-steel text-white font-semibold">
        <td className="px-4 py-3">Total</td>
        <td className="px-4 py-3 text-right tabular-nums">3</td>
      </tr>
    ),
  },
}
export const WithTestId: Story = { args: { testId: 'queues-table' } }
