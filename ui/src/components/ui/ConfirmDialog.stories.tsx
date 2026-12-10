import type { Meta, StoryObj } from '@storybook/react'
import { expect, fn, userEvent, within } from '@storybook/test'
import { Trash2 } from 'lucide-react'
import { ConfirmDialog } from './index'

const meta: Meta<typeof ConfirmDialog> = {
  title: 'Primitives/ConfirmDialog',
  component: ConfirmDialog,
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen' },
  args: {
    title: 'Delete mission',
    icon: <Trash2 className="w-5 h-5 text-red-400" />,
    confirmLabel: 'Delete',
    workingLabel: 'Deleting…',
    tone: 'red',
    working: false,
    onCancel: () => {},
    onConfirm: () => {},
    children: <p className="text-gray-300">Delete mission security-audit? This cannot be undone.</p>,
  },
}
export default meta
type Story = StoryObj<typeof ConfirmDialog>

export const Default: Story = { parameters: { expect: ['Delete mission security-audit? This cannot be undone.'] } }
/** While working both buttons are disabled and the confirm button shows the working label. */
export const Working: Story = { parameters: { expect: ['Delete mission security-audit? This cannot be undone.'] }, args: { working: true } }
export const WithError: Story = { parameters: { expect: ['403 Forbidden'] }, args: { error: 'DELETE /api/missions/security-audit: 403 Forbidden' } }

/** Confirm calls onConfirm exactly once and not onCancel. */
export const Confirm: Story = {
  parameters: { expect: ['Delete mission security-audit? This cannot be undone.'] },
  args: { onCancel: fn(), onConfirm: fn() },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Delete' }))
    await expect(args.onConfirm).toHaveBeenCalledTimes(1)
    await expect(args.onCancel).not.toHaveBeenCalled()
  },
}

/** Cancel calls onCancel exactly once and not onConfirm. */
export const Cancel: Story = {
  parameters: { expect: ['Delete mission security-audit? This cannot be undone.'] },
  args: { onCancel: fn(), onConfirm: fn() },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Cancel' }))
    await expect(args.onCancel).toHaveBeenCalledTimes(1)
    await expect(args.onConfirm).not.toHaveBeenCalled()
  },
}

/** While working, clicking either button calls nothing. */
export const WorkingIgnoresClicks: Story = {
  parameters: { expect: ['Delete mission security-audit? This cannot be undone.'] },
  args: { working: true, onCancel: fn(), onConfirm: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Cancel' }), { pointerEventsCheck: 0 })
    await userEvent.click(canvas.getByRole('button', { name: 'Deleting…' }), { pointerEventsCheck: 0 })
    await expect(args.onCancel).not.toHaveBeenCalled()
    await expect(args.onConfirm).not.toHaveBeenCalled()
  },
}
