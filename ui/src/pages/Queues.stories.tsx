import type { Meta, StoryObj } from '@storybook/react'
import { QueuesPage } from './Queues'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof QueuesPage> = {
  title: 'Pages/Queues',
  component: QueuesPage,
}
export default meta
type Story = StoryObj<typeof QueuesPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/queues', expect: ['6 pending · 5 in flight', 'lancelot-consumer'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/queues' })
export const Loading: Story = pageStory({ state: 'loading', url: '/queues' })
export const Error: Story = pageStory({ state: 'error', url: '/queues', expect: ['Failed to load queues: upstream unavailable'] })
