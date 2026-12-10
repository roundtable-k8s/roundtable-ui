import type { Meta, StoryObj } from '@storybook/react'
import { RoundTablesPage } from './RoundTables'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof RoundTablesPage> = {
  title: 'Pages/RoundTables',
  component: RoundTablesPage,
}
export default meta
type Story = StoryObj<typeof RoundTablesPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/roundtables', expect: ['2 round tables', '$12.34 / $50.00', 'fleet-b'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/roundtables' })
export const Loading: Story = pageStory({ state: 'loading', url: '/roundtables' })
export const Error: Story = pageStory({ state: 'error', url: '/roundtables', expect: ['Failed to load round tables: upstream unavailable'] })
