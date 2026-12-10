import type { Meta, StoryObj } from '@storybook/react'
import { LivePage } from './Live'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof LivePage> = {
  title: 'Pages/Live',
  component: LivePage,
}
export default meta
type Story = StoryObj<typeof LivePage>

/** Running tab (default). */
export const Loaded: Story = pageStory({ state: 'loaded', url: '/live' })
export const Empty: Story = pageStory({ state: 'empty', url: '/live' })
export const Loading: Story = pageStory({ state: 'loading', url: '/live' })
export const Error: Story = pageStory({ state: 'error', url: '/live' })
/** Message Flow tab. */
export const FlowLoaded: Story = pageStory({ state: 'loaded', url: '/live?tab=flow', expect: ['galahad', 'lancelot'] })
export const FlowEmpty: Story = pageStory({ state: 'empty', url: '/live?tab=flow' })
export const FlowError: Story = pageStory({ state: 'error', url: '/live?tab=flow', expect: ['Failed to load fleet: upstream unavailable'] })
