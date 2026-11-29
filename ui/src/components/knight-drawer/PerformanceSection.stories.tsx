import type { Meta, StoryObj } from '@storybook/react'
import { PerformanceSection } from './PerformanceSection'
import { baseKnight, drawerWidth, fullKnight, narrowWidth } from '../../test/fixtures/knightDrawer'

const meta: Meta<typeof PerformanceSection> = {
  title: 'Components/KnightDrawer/PerformanceSection',
  component: PerformanceSection,
  tags: ['autodocs'],
  decorators: [drawerWidth],
}
export default meta

type Story = StoryObj<typeof PerformanceSection>

/** Completed, failed, cost and success rate. */
export const Normal: Story = { args: { knightDetail: fullKnight } }

/** No tasks yet: zero counts, no success rate. */
export const ZeroTasks: Story = { args: { knightDetail: { ...baseKnight, tasksCompleted: 0, tasksFailed: 0, totalCost: '0.00' } } }

/** Only a cost reported; counts missing. */
export const CostOnly: Story = { args: { knightDetail: { ...baseKnight, totalCost: '3.10' } } }

/** Large counts and cost in a narrow box. */
export const LargeValuesNarrow: Story = {
  args: { knightDetail: { ...fullKnight, tasksCompleted: 1_284_903, tasksFailed: 98_211, totalCost: '123456.78' } },
  decorators: [narrowWidth],
}
