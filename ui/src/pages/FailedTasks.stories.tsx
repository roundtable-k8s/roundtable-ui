import type { Meta, StoryObj } from '@storybook/react'
import { FailedTasksPage } from './FailedTasks'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof FailedTasksPage> = {
  title: 'Pages/FailedTasks',
  component: FailedTasksPage,
}
export default meta
type Story = StoryObj<typeof FailedTasksPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/failed', expect: ['1 failed task', 'rollout timed out after 600s', 'deploy-roundtable-ui / rollout'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/failed' })
export const Loading: Story = pageStory({ state: 'loading', url: '/failed' })
export const Error: Story = pageStory({ state: 'error', url: '/failed', expect: ['upstream unavailable'] })
