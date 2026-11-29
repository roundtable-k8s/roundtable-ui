import type { Meta, StoryObj } from '@storybook/react'
import { SnapshotsSection } from './SnapshotsSection'
import type { Knight } from '../../hooks/useFleet'
import { baseKnight, drawerWidth, narrowWidth, NOW } from '../../test/fixtures/knightDrawer'

// No network on render: SnapshotButton only POSTs (and then polls) after a click.
const meta: Meta<typeof SnapshotsSection> = {
  title: 'Components/KnightDrawer/SnapshotsSection',
  component: SnapshotsSection,
  tags: ['autodocs'],
  decorators: [drawerWidth],
  args: { knight: baseKnight, onDetail: () => {}, now: NOW },
}
export default meta

type Story = StoryObj<typeof SnapshotsSection>

const withSnaps = (d: Partial<Knight>): Knight => ({ ...baseKnight, ...d })

/** One ready and one pending snapshot. */
export const Normal: Story = {
  args: {
    knightDetail: withSnaps({
      workspaceSnapshots: [
        { name: 'galahad-snap-1', createdAt: '2026-02-01T00:00:00Z', readyToUse: true },
        { name: 'galahad-snap-2', createdAt: '2026-03-01T11:50:00Z', readyToUse: false },
      ],
      workspaceSnapshotsCondition: { status: 'True', reason: 'SnapshotReady' },
    }),
  },
}

/** No snapshots yet. */
export const Empty: Story = { args: { knightDetail: baseKnight } }

/** The WorkspaceSnapshots condition reports a failure with a message. */
export const ConditionError: Story = {
  args: {
    knightDetail: withSnaps({
      workspaceSnapshotsCondition: {
        status: 'False',
        reason: 'SnapshotClassMissing',
        message: 'no VolumeSnapshotClass is set for the workspace StorageClass; set spec.workspace.snapshotClassName',
      },
    }),
  },
}

/** Many snapshots with long names, one with no creation time. */
export const ManyLongNames: Story = {
  args: {
    knightDetail: withSnaps({
      workspaceSnapshots: [
        { name: 'galahad-workspace-snapshot-with-a-very-long-generated-name-20260301-115000', readyToUse: true },
        ...Array.from({ length: 15 }, (_, i) => ({
          name: `galahad-snap-${String(i).padStart(3, '0')}`,
          createdAt: `2026-02-${String(i + 1).padStart(2, '0')}T08:00:00Z`,
          readyToUse: i % 4 !== 0,
        })),
      ],
    }),
  },
}

/** Long names and a long condition in a narrow box. */
export const Narrow: Story = {
  args: { knightDetail: ManyLongNames.args!.knightDetail! },
  decorators: [narrowWidth],
}
