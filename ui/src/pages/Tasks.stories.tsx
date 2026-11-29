import type { Meta, StoryObj } from '@storybook/react'
import { TasksPage } from './Tasks'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof TasksPage> = {
  title: 'Pages/Tasks',
  component: TasksPage,
}
export default meta
type Story = StoryObj<typeof TasksPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/quests' })
export const Empty: Story = pageStory({ state: 'empty', url: '/quests' })
export const Loading: Story = pageStory({ state: 'loading', url: '/quests' })
export const Error: Story = pageStory({ state: 'error', url: '/quests' })
