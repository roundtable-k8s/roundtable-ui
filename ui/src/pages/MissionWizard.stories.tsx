import type { Meta, StoryObj } from '@storybook/react'
import { fn } from '@storybook/test'
import { MissionWizard } from './MissionWizard'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof MissionWizard> = {
  title: 'Pages/MissionWizard',
  component: MissionWizard,
  args: { onClose: fn(), onCreated: fn() },
}
export default meta
type Story = StoryObj<typeof MissionWizard>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/missions', expect: ['Create Mission', 'personal'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/missions' })
export const Loading: Story = pageStory({ state: 'loading', url: '/missions' })
export const Error: Story = pageStory({ state: 'error', url: '/missions', expect: ['Create Mission'] })
