import type { Meta, StoryObj } from '@storybook/react'
import { LivePage } from './Live'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof LivePage> = {
  title: 'Pages/Live',
  component: LivePage,
}
export default meta
type Story = StoryObj<typeof LivePage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/flow', expect: ['galahad', 'lancelot'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/flow' })
export const Loading: Story = pageStory({ state: 'loading', url: '/flow' })
export const Error: Story = pageStory({ state: 'error', url: '/flow', expect: ['Failed to load fleet: upstream unavailable'] })
