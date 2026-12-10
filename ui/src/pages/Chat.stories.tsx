import type { Meta, StoryObj } from '@storybook/react'
import { ChatPage } from './Chat'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof ChatPage> = {
  title: 'Pages/Chat',
  component: ChatPage,
}
export default meta
type Story = StoryObj<typeof ChatPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/chat', expect: ['galahad', 'lancelot'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/chat' })
export const Loading: Story = pageStory({ state: 'loading', url: '/chat' })
export const Error: Story = pageStory({ state: 'error', url: '/chat', expect: ['upstream unavailable'] })
