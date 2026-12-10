import type { Meta, StoryObj } from '@storybook/react'
import { MissionsPage } from './Missions'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof MissionsPage> = {
  title: 'Pages/Missions',
  component: MissionsPage,
}
export default meta
type Story = StoryObj<typeof MissionsPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/missions', expect: ['3 missions', 'harden-ingress', 'Total Cost$22.01'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/missions' })
export const Loading: Story = pageStory({ state: 'loading', url: '/missions' })
export const Error: Story = pageStory({ state: 'error', url: '/missions', expect: ['Failed to load missions: upstream unavailable'] })
