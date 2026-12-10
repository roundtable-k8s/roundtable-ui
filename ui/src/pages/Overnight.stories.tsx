import type { Meta, StoryObj } from '@storybook/react'
import { OvernightPage } from './Overnight'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof OvernightPage> = {
  title: 'Pages/Overnight',
  component: OvernightPage,
}
export default meta
type Story = StoryObj<typeof OvernightPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/overnight', expect: ['Runs finished2', 'rollout timed out after 600s'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/overnight' })
export const Loading: Story = pageStory({ state: 'loading', url: '/overnight' })
export const Error: Story = pageStory({ state: 'error', url: '/overnight', expect: ['Chains: upstream unavailable'] })
