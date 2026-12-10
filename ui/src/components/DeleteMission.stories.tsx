import type { Meta, StoryObj } from '@storybook/react'
import { expect, fn, userEvent, waitFor, within } from '@storybook/test'
import { DeleteMission } from './DeleteMission'
import { stubFetch } from '../test/storyFetch'

// Rendering sends nothing; only confirming the dialog calls DELETE /api/missions/<name>,
// which has no backend in Storybook and so shows the dialog's error state.
const meta: Meta<typeof DeleteMission> = {
  title: 'Components/DeleteMission',
  component: DeleteMission,
  tags: ['autodocs'],
  args: { name: 'security-audit-2026-11', onDeleted: () => {} },
}
export default meta

type Story = StoryObj<typeof DeleteMission>

/** The full-size button, as on the mission detail page. */
export const Default: Story = {}

/** The small button used inside a mission card. */
export const Compact: Story = { args: { compact: true } }

/** The confirmation dialog, opened by the play function. */
export const ConfirmOpen: Story = {
  args: { onDeleted: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: /delete/i }))
    const dialog = canvas.getByRole('dialog', { name: `Delete ${args.name}?` })
    await expect(dialog).toHaveTextContent(args.name)
    await expect(within(dialog).getByRole('button', { name: 'Delete' })).toBeEnabled()
    await expect(args.onDeleted).not.toHaveBeenCalled()
  },
}

/** Cancel closes the dialog without deleting. */
export const Cancelled: Story = {
  args: { onDeleted: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: /delete/i }))
    await userEvent.click(within(canvas.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    await expect(canvas.queryByRole('dialog')).not.toBeInTheDocument()
    await expect(args.onDeleted).not.toHaveBeenCalled()
  },
}

/** Confirming sends DELETE; on success the dialog closes and onDeleted is called. */
export const Deleted: Story = {
  args: { onDeleted: fn() },
  decorators: [stubFetch({ '/api/missions/security-audit-2026-11': { json: {} } })],
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: /delete/i }))
    await userEvent.click(within(canvas.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(args.onDeleted).toHaveBeenCalledTimes(1))
    await expect(canvas.queryByRole('dialog')).not.toBeInTheDocument()
  },
}

/** A failed DELETE keeps the dialog open with the error, and onDeleted is not called. */
export const DeleteFailed: Story = {
  args: { onDeleted: fn() },
  decorators: [stubFetch({ '/api/missions/security-audit-2026-11': { status: 500, body: 'mission is locked' } })],
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: /delete/i }))
    const dialog = canvas.getByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await expect(await within(dialog).findByRole('alert')).toHaveTextContent('mission is locked')
    await expect(args.onDeleted).not.toHaveBeenCalled()
  },
}

/** Stress: a long mission name in the dialog title and body. */
export const LongName: Story = {
  args: { name: 'nightly-dependency-upgrade-across-every-repository-in-the-organisation-2026-11-29', onDeleted: fn() },
  play: ConfirmOpen.play,
}
