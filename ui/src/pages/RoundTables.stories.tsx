import type { Meta, StoryObj } from '@storybook/react'
import { RoundTablesPage } from './RoundTables'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof RoundTablesPage> = {
  title: 'Pages/RoundTables',
  component: RoundTablesPage,
}
export default meta
type Story = StoryObj<typeof RoundTablesPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/missions?tab=tables', expect: ['2 round tables', '$12.34 / $50.00', 'fleet-b'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/missions?tab=tables' })
export const Loading: Story = pageStory({ state: 'loading', url: '/missions?tab=tables' })
export const Error: Story = pageStory({ state: 'error', url: '/missions?tab=tables', expect: ['Failed to load round tables: upstream unavailable'] })
