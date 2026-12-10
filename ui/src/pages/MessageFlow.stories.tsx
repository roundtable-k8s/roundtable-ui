import type { Meta, StoryObj } from '@storybook/react'
import { MessageFlowPage } from './MessageFlow'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof MessageFlowPage> = {
  title: 'Pages/Message Flow',
  component: MessageFlowPage,
}
export default meta
type Story = StoryObj<typeof MessageFlowPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/flow' })
export const Empty: Story = pageStory({ state: 'empty', url: '/flow' })
export const Loading: Story = pageStory({ state: 'loading', url: '/flow' })
export const Error: Story = pageStory({ state: 'error', url: '/flow' })
