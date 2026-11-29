import type { Meta, StoryObj } from '@storybook/react'
import { ConfigurationSection } from './ConfigurationSection'
import { baseKnight, drawerWidth, fullKnight, narrowWidth, LONG_MODEL } from '../../test/fixtures/knightDrawer'

const meta: Meta<typeof ConfigurationSection> = {
  title: 'Components/KnightDrawer/ConfigurationSection',
  component: ConfigurationSection,
  tags: ['autodocs'],
  decorators: [drawerWidth],
}
export default meta

type Story = StoryObj<typeof ConfigurationSection>

/** Model, runtime, concurrency and timeout. */
export const Normal: Story = { args: { knightDetail: fullKnight } }

/** A suspended sandbox knight. */
export const SuspendedSandbox: Story = { args: { knightDetail: { ...fullKnight, suspend: true, runtime: 'sandbox' } } }

/** Concurrency 0 still shows; the drawer hides the section when nothing is set. */
export const ZeroConcurrency: Story = { args: { knightDetail: { ...baseKnight, concurrency: 0 } } }

/** A long model ID in a narrow box. */
export const LongModelNarrow: Story = {
  args: { knightDetail: { ...fullKnight, model: LONG_MODEL } },
  decorators: [narrowWidth],
}
