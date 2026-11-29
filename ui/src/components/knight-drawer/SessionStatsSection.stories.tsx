import type { Meta, StoryObj } from '@storybook/react'
import { SessionStatsSection } from './SessionStatsSection'
import { drawerWidth, narrowWidth, sessionStats } from '../../test/fixtures/knightDrawer'

const meta: Meta<typeof SessionStatsSection> = {
  title: 'Components/KnightDrawer/SessionStatsSection',
  component: SessionStatsSection,
  tags: ['autodocs'],
  decorators: [drawerWidth],
}
export default meta

type Story = StoryObj<typeof SessionStatsSection>

/** A session with messages, tool calls, tokens and cost. */
export const Normal: Story = { args: { session: sessionStats } }

/** A fresh session: all zeros. */
export const Zero: Story = {
  args: {
    session: {
      sessionId: 'sess-empty', userMessages: 0, assistantMessages: 0, toolCalls: 0, totalMessages: 0,
      tokens: { input: 0, output: 0, total: 0 }, cost: 0,
    },
  },
}

/** Very large counts in a narrow box. */
export const LargeValuesNarrow: Story = {
  args: {
    session: {
      sessionId: 'sess-big', userMessages: 48_210, assistantMessages: 51_377, toolCalls: 912_004, totalMessages: 99_587,
      tokens: { input: 1_284_903_221, output: 98_211_004, total: 1_383_114_225 }, cost: 18_342.0712,
    },
  },
  decorators: [narrowWidth],
}
