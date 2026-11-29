import type { Meta, StoryObj } from '@storybook/react'
import { Plus, X } from 'lucide-react'
import { expect, fn, userEvent, within } from '@storybook/test'
import { Button } from './index'

const meta: Meta<typeof Button> = { title: 'Primitives/Button', component: Button, tags: ['autodocs'], args: { children: 'Button' } }
export default meta
type Story = StoryObj<typeof Button>

export const Default: Story = {}
export const Gold: Story = { args: { tone: 'gold', icon: <Plus className="w-4 h-4" />, children: 'New' } }
export const Danger: Story = { args: { tone: 'red', children: 'Cancel run' } }
export const Small: Story = { args: { size: 'sm', children: 'Load more' } }
/** A disabled button does not call onClick. */
export const Disabled: Story = {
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
  args: { onClick: fn() },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Button' }))
    await expect(args.onClick).toHaveBeenCalledTimes(1)
  },
}
export const Solid: Story = { args: { tone: 'solid', children: 'Retry 3' } }
export const Ghost: Story = { args: { tone: 'ghost', children: 'Clear' } }
export const Link: Story = { args: { tone: 'link', size: 'sm', children: 'Retry' } }
export const IconOnly: Story = { args: { tone: 'ghost', size: 'icon', 'aria-label': 'Close', children: <X className="w-4 h-4" /> } }
