import type { Meta, StoryObj } from '@storybook/react'
import { SessionsPage } from './Sessions'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof SessionsPage> = {
  title: 'Pages/Sessions',
  component: SessionsPage,
}
export default meta
type Story = StoryObj<typeof SessionsPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/sessions', expect: ['Tokens206,458', 'Cost$2.46'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/sessions' })
export const Loading: Story = pageStory({ state: 'loading', url: '/sessions' })
export const Error: Story = pageStory({ state: 'error', url: '/sessions', expect: ['Could not load the fleet: upstream unavailable'] })
