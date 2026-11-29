import type { Meta, StoryObj } from '@storybook/react'
import { StatusBar } from './StatusBar'
import { baseKnight, drawerWidth, narrowWidth, NOW, LONG_NAME } from '../../test/fixtures/knightDrawer'

const meta: Meta<typeof StatusBar> = {
  title: 'Components/KnightDrawer/StatusBar',
  component: StatusBar,
  tags: ['autodocs'],
  decorators: [drawerWidth],
  args: { now: NOW },
}
export default meta

type Story = StoryObj<typeof StatusBar>

/** Online: uptime from the container start time. */
export const Online: Story = { args: { knight: { ...baseKnight, startedAt: '2026-02-26T00:00:00Z' } } }

/** Starting. */
export const Starting: Story = { args: { knight: { ...baseKnight, status: 'starting', ready: false, createdAt: '2026-03-01T11:59:30Z' } } }

/** Offline with restarts: age from the creation time. */
export const Offline: Story = { args: { knight: { ...baseKnight, status: 'offline', ready: false, restarts: 5, createdAt: '2026-03-01T11:15:00Z' } } }

/** Scaled to zero. */
export const ScaledToZero: Story = { args: { knight: { ...baseKnight, status: 'scaled-to-zero', ready: false, createdAt: '2026-01-01T00:00:00Z' } } }

/** No timestamps and no age: falls back to a dash. */
export const MissingTimes: Story = { args: { knight: { ...baseKnight, age: '' } } }

/** Long name and many restarts in a narrow box. */
export const LongNameNarrow: Story = {
  args: { knight: { ...baseKnight, name: LONG_NAME, restarts: 1234, startedAt: '2025-01-01T00:00:00Z' } },
  decorators: [narrowWidth],
}
