import type { Meta, StoryObj } from '@storybook/react'
import { TalkPage } from './Talk'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof TalkPage> = {
  title: 'Pages/Talk',
  component: TalkPage,
}
export default meta
type Story = StoryObj<typeof TalkPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/talk' })
export const DispatchTab: Story = pageStory({ state: 'loaded', url: '/talk?tab=dispatch' })
export const Loading: Story = pageStory({ state: 'loading', url: '/talk' })
export const Error: Story = pageStory({ state: 'error', url: '/talk' })
