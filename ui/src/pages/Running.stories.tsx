import type { Meta, StoryObj } from '@storybook/react'
import { RunningPage } from './Running'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof RunningPage> = {
  title: 'Pages/Running',
  component: RunningPage,
}
export default meta
type Story = StoryObj<typeof RunningPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/running' })
export const Empty: Story = pageStory({ state: 'empty', url: '/running' })
export const Loading: Story = pageStory({ state: 'loading', url: '/running' })
export const Error: Story = pageStory({ state: 'error', url: '/running' })
