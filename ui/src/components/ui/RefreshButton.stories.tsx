import type { Meta, StoryObj } from '@storybook/react'
import { expect, fn, userEvent, within } from '@storybook/test'
import { RefreshButton } from './index'

const meta: Meta<typeof RefreshButton> = { title: 'Primitives/RefreshButton', component: RefreshButton, tags: ['autodocs'], args: { onClick: () => {} } }
export default meta
type Story = StoryObj<typeof RefreshButton>

export const Idle: Story = { parameters: { expect: ['Refresh'] } }
export const Loading: Story = { parameters: { expect: ['Refresh'] }, args: { loading: true } }
export const Disabled: Story = { parameters: { expect: ['Refresh'] }, args: { disabled: true } }
export const WithUpdatedAt: Story = { parameters: { expect: [/Updated/] }, args: { updatedAt: 1700000000000 } }

/** Clicking Refresh calls onClick. */
export const ClickRefreshes: Story = {
  args: { onClick: fn() },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Refresh' }))
    await expect(args.onClick).toHaveBeenCalledTimes(1)
  },
}

/** A disabled Refresh does not call onClick. */
export const DisabledIgnoresClick: Story = {
  args: { disabled: true, onClick: fn() },
  play: async ({ canvasElement, args }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Refresh' })
    await expect(button).toBeDisabled()
    await userEvent.click(button, { pointerEventsCheck: 0 })
    await expect(args.onClick).not.toHaveBeenCalled()
  },
}
