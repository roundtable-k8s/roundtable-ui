import type { Meta, StoryObj } from '@storybook/react'
import { DashboardPage } from './Dashboard'
import { pageStory } from '../test/pageStory'

const meta: Meta = {
  title: 'Pages/Dashboard',
  component: DashboardPage,
}
export default meta
type Story = StoryObj

export const Loaded: Story = pageStory({ state: 'loaded', url: '/' })
export const Empty: Story = pageStory({ state: 'empty', url: '/' })
export const Loading: Story = pageStory({ state: 'loading', url: '/' })
export const Error: Story = pageStory({ state: 'error', url: '/' })

/** The cost panel open (`/?costs=1`, where `/costs` redirects), with the usage trends. */
export const CostDetails: Story = pageStory({ state: 'loaded', url: '/?costs=1' })
export const CostDetailsEmpty: Story = pageStory({ state: 'empty', url: '/?costs=1' })
