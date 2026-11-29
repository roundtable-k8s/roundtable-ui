import type { Meta, StoryObj } from '@storybook/react'
import { RuntimeSection } from './RuntimeSection'
import { drawerWidth, narrowWidth, runtimeStats, LONG_MODEL } from '../../test/fixtures/knightDrawer'

const meta: Meta<typeof RuntimeSection> = {
  title: 'Components/KnightDrawer/RuntimeSection',
  component: RuntimeSection,
  tags: ['autodocs'],
  decorators: [drawerWidth],
}
export default meta

type Story = StoryObj<typeof RuntimeSection>

/** One active task (shown in yellow). */
export const Normal: Story = { args: { runtime: runtimeStats } }

/** Idle and just started. */
export const IdleJustStarted: Story = { args: { runtime: { ...runtimeStats, uptime: 0, activeTasks: 0 } } }

/** Invalid uptime shows a dash. */
export const InvalidUptime: Story = { args: { runtime: { ...runtimeStats, uptime: -1 } } }

/** Long model ID, long uptime, many tasks, narrow box. */
export const StressNarrow: Story = {
  args: { runtime: { model: LONG_MODEL, uptime: 400 * 24 * 3600, activeTasks: 128 } },
  decorators: [narrowWidth],
}
