import type { Meta, StoryObj } from '@storybook/react'
import { RecentActivitySection } from './RecentActivitySection'
import type { SessionEntry } from '../../hooks/useKnightSession'
import { drawerWidth, narrowWidth, recentEntries } from '../../test/fixtures/knightDrawer'

const meta: Meta<typeof RecentActivitySection> = {
  title: 'Components/KnightDrawer/RecentActivitySection',
  component: RecentActivitySection,
  tags: ['autodocs'],
  decorators: [drawerWidth],
}
export default meta

type Story = StoryObj<typeof RecentActivitySection>

const many: SessionEntry[] = Array.from({ length: 40 }, (_, i) => ({
  ...recentEntries[i % recentEntries.length],
  id: `m${i}`,
  timestamp: `2026-03-01T11:${String(i).padStart(2, '0')}:00Z`,
  text: i % 5 === 0 ? 'A long message. '.repeat(30).trim() : recentEntries[i % recentEntries.length].text,
}))

/** A few compact entries. */
export const Normal: Story = { args: { recent: recentEntries, recentLoading: false } }

/** Loading the first page. */
export const Loading: Story = { args: { recent: [], recentLoading: true } }

/** Nothing yet. */
export const Empty: Story = { args: { recent: [], recentLoading: false } }

/** 40 entries scroll inside the section. */
export const ManyEntries: Story = { args: { recent: many, recentLoading: false } }

/** Long text and tool input in a narrow box. */
export const Narrow: Story = {
  args: {
    recent: [
      { id: 'n1', parentId: null, type: 'tool_call', toolName: 'bash', timestamp: '2026-03-01T11:58:00Z', input: 'kubectl get pods --all-namespaces -o jsonpath={.items[*].spec.containers[*].image}' },
      many[0],
    ],
    recentLoading: false,
  },
  decorators: [narrowWidth],
}
