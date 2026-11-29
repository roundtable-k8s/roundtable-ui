import type { Meta, StoryObj } from '@storybook/react'
import { SessionsPage } from './Sessions'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof SessionsPage> = {
  title: 'Pages/Sessions',
  component: SessionsPage,
}
export default meta
type Story = StoryObj<typeof SessionsPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/sessions' })
export const Empty: Story = pageStory({ state: 'empty', url: '/sessions' })
export const Loading: Story = pageStory({ state: 'loading', url: '/sessions' })
export const Error: Story = pageStory({ state: 'error', url: '/sessions' })
