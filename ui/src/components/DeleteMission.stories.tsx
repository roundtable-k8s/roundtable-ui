import type { Meta, StoryObj } from '@storybook/react'
import { userEvent, within } from '@storybook/test'
import { DeleteMission } from './DeleteMission'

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
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: /delete/i }))
  },
}

/** Stress: a long mission name in the dialog title and body. */
export const LongName: Story = {
  args: { name: 'nightly-dependency-upgrade-across-every-repository-in-the-organisation-2026-11-29' },
  play: ConfirmOpen.play,
}
