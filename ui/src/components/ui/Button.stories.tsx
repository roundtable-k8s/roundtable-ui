import type { Meta, StoryObj } from '@storybook/react'
import { Plus, X } from 'lucide-react'
import { expect, fn, userEvent, within } from '@storybook/test'
import { Button } from './index'

const meta: Meta<typeof Button> = { title: 'Primitives/Button', component: Button, tags: ['autodocs'], args: { children: 'Button' } }
export default meta
type Story = StoryObj<typeof Button>

export const Default: Story = { parameters: { expect: ['Button'] } }
export const Gold: Story = { parameters: { expect: ['New'] }, args: { tone: 'gold', icon: <Plus className="w-4 h-4" />, children: 'New' } }
export const Danger: Story = { parameters: { expect: ['Cancel run'] }, args: { tone: 'red', children: 'Cancel run' } }
export const Small: Story = { parameters: { expect: ['Load more'] }, args: { size: 'sm', children: 'Load more' } }
/** A disabled button does not call onClick. */
export const Disabled: Story = {
  parameters: { expect: ['Button'] },
  args: { tone: 'gold', disabled: true, onClick: fn() },
  play: async ({ canvasElement, args }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Button' })
    await expect(button).toBeDisabled()
    await userEvent.click(button, { pointerEventsCheck: 0 })
    await expect(args.onClick).not.toHaveBeenCalled()
  },
}
/** An enabled button calls onClick once per click. */
export const Clicks: Story = {
  parameters: { expect: ['Button'] },
  args: { onClick: fn() },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Button' }))
    await expect(args.onClick).toHaveBeenCalledTimes(1)
  },
}
export const Solid: Story = { parameters: { expect: ['Retry 3'] }, args: { tone: 'solid', children: 'Retry 3' } }
export const Ghost: Story = { parameters: { expect: ['Clear'] }, args: { tone: 'ghost', children: 'Clear' } }
export const Link: Story = { parameters: { expect: ['Retry'] }, args: { tone: 'link', size: 'sm', children: 'Retry' } }
export const IconOnly: Story = { args: { tone: 'ghost', size: 'icon', 'aria-label': 'Close', children: <X className="w-4 h-4" /> } }
