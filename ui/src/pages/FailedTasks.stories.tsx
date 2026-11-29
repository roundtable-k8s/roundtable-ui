import type { Meta, StoryObj } from '@storybook/react'
import { FailedTasksPage } from './FailedTasks'
import { pageStory } from '../test/pageStory'
import { deadLettersRoutes } from '../test/fixtures/pageApi'

const meta: Meta<typeof FailedTasksPage> = {
  title: 'Pages/FailedTasks',
  component: FailedTasksPage,
}
export default meta
type Story = StoryObj<typeof FailedTasksPage>

export const Loaded: Story = pageStory(deadLettersRoutes.loaded(), { url: '/failed' })
export const Empty: Story = pageStory(deadLettersRoutes.empty(), { url: '/failed' })
export const Loading: Story = pageStory(deadLettersRoutes.loading(), { url: '/failed' })
export const Error: Story = pageStory(deadLettersRoutes.error(), { url: '/failed' })
