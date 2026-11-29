import type { Meta, StoryObj } from '@storybook/react'
import { ChainsPage } from './Chains'
import { pageStory } from '../test/pageStory'
import { chainsRoutes } from '../test/fixtures/pageApi'

const meta: Meta<typeof ChainsPage> = {
  title: 'Pages/Chains',
  component: ChainsPage,
}
export default meta
type Story = StoryObj<typeof ChainsPage>

export const Loaded: Story = pageStory(chainsRoutes.loaded(), { url: '/chains' })
export const Empty: Story = pageStory(chainsRoutes.empty(), { url: '/chains' })
export const Loading: Story = pageStory(chainsRoutes.loading(), { url: '/chains' })
export const Error: Story = pageStory(chainsRoutes.error(), { url: '/chains' })
