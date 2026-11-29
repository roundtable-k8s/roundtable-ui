import type { Meta, StoryObj } from '@storybook/react'
import { QueuesPage } from './Queues'
import { pageStory } from '../test/pageStory'
import { queuesRoutes } from '../test/fixtures/pageApi'

const meta: Meta<typeof QueuesPage> = {
  title: 'Pages/Queues',
  component: QueuesPage,
}
export default meta
type Story = StoryObj<typeof QueuesPage>

export const Loaded: Story = pageStory(queuesRoutes.loaded(), { url: '/queues' })
export const Empty: Story = pageStory(queuesRoutes.empty(), { url: '/queues' })
export const Loading: Story = pageStory(queuesRoutes.loading(), { url: '/queues' })
export const Error: Story = pageStory(queuesRoutes.error(), { url: '/queues' })
