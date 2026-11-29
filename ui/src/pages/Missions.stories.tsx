import type { Meta, StoryObj } from '@storybook/react'
import { MissionsPage } from './Missions'
import { pageStory } from '../test/pageStory'
import { missionsRoutes } from '../test/fixtures/pageApi'

const meta: Meta<typeof MissionsPage> = {
  title: 'Pages/Missions',
  component: MissionsPage,
}
export default meta
type Story = StoryObj<typeof MissionsPage>

export const Loaded: Story = pageStory(missionsRoutes.loaded(), { url: '/missions' })
export const Empty: Story = pageStory(missionsRoutes.empty(), { url: '/missions' })
export const Loading: Story = pageStory(missionsRoutes.loading(), { url: '/missions' })
export const Error: Story = pageStory(missionsRoutes.error(), { url: '/missions' })
