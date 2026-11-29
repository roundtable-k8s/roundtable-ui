import type { Meta, StoryObj } from '@storybook/react'
import { DashboardPage } from './Dashboard'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof DashboardPage> = {
  title: 'Pages/Dashboard',
  component: DashboardPage,
}
export default meta
type Story = StoryObj<typeof DashboardPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/' })
export const Empty: Story = pageStory({ state: 'empty', url: '/' })
export const Loading: Story = pageStory({ state: 'loading', url: '/' })
export const Error: Story = pageStory({ state: 'error', url: '/' })
