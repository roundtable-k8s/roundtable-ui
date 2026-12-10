import type { Meta, StoryObj } from '@storybook/react'
import { DashboardPage } from './Dashboard'
import { pageStory } from '../test/pageStory'

const meta: Meta = {
  title: 'Pages/Dashboard',
  component: DashboardPage,
}
export default meta
type Story = StoryObj

export const Loaded: Story = pageStory({ state: 'loaded', url: '/', expect: ['Knights Online2/5', 'Session Cost$8.56', 'lancelot'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/' })
export const Loading: Story = pageStory({ state: 'loading', url: '/' })
export const Error: Story = pageStory({ state: 'error', url: '/', expect: ['Failed to load fleet: upstream unavailable'] })

/** The cost panel open (`/?costs=1`, where `/costs` redirects), with the usage trends. */
export const CostDetails: Story = pageStory({ state: 'loaded', url: '/?costs=1', expect: ['Session Cost$8.56', 'lancelot'] })
export const CostDetailsEmpty: Story = pageStory({ state: 'empty', url: '/?costs=1' })
