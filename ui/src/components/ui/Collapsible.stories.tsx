import type { Meta, StoryObj } from '@storybook/react'
import { expect, userEvent, within } from '@storybook/test'
import { Collapsible } from './index'

const meta: Meta<typeof Collapsible> = {
  title: 'Primitives/Collapsible',
  component: Collapsible,
  tags: ['autodocs'],
  args: { title: 'Details', children: <p className="text-gray-400 text-sm">Hidden until opened.</p> },
}
export default meta
type Story = StoryObj<typeof Collapsible>

export const Closed: Story = { parameters: { expect: ['Details'] } }
export const Open: Story = { parameters: { expect: ['Details', 'Hidden until opened.'] }, args: { defaultOpen: true } }

/** Clicking the header toggles the body; aria-expanded follows. */
export const Toggles: Story = {
  parameters: { expect: ['Details'] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const header = canvas.getByRole('button', { name: 'Details' })
    await expect(header).toHaveAttribute('aria-expanded', 'false')
    await expect(canvas.queryByText('Hidden until opened.')).not.toBeInTheDocument()
    await userEvent.click(header)
    await expect(header).toHaveAttribute('aria-expanded', 'true')
    await expect(canvas.getByText('Hidden until opened.')).toBeVisible()
    await userEvent.click(header)
    await expect(header).toHaveAttribute('aria-expanded', 'false')
    await expect(canvas.queryByText('Hidden until opened.')).not.toBeInTheDocument()
  },
}
