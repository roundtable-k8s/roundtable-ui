import type { Meta, StoryObj } from '@storybook/react'
import { CostDashboardPage } from './CostDashboard'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof CostDashboardPage> = {
  title: 'Pages/CostDashboard',
  component: CostDashboardPage,
}
export default meta
type Story = StoryObj<typeof CostDashboardPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/costs' })
export const Empty: Story = pageStory({ state: 'empty', url: '/costs' })
export const Loading: Story = pageStory({ state: 'loading', url: '/costs' })
export const Error: Story = pageStory({ state: 'error', url: '/costs' })
