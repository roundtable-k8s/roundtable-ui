import type { Meta, StoryObj } from '@storybook/react'
import { QueuesPage } from './Queues'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof QueuesPage> = {
  title: 'Pages/Queues',
  component: QueuesPage,
}
export default meta
type Story = StoryObj<typeof QueuesPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/fleet?tab=queues', expect: ['6 pending · 5 in flight', 'lancelot-consumer'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/fleet?tab=queues' })
export const Loading: Story = pageStory({ state: 'loading', url: '/fleet?tab=queues' })
export const Error: Story = pageStory({ state: 'error', url: '/fleet?tab=queues', expect: ['Failed to load queues: upstream unavailable'] })
