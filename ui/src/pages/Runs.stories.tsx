import type { Meta, StoryObj } from '@storybook/react'
import { RunsPage } from './Runs'
import { pageStory } from '../test/pageStory'
import { runsRoutes } from '../test/fixtures/pageApi'

const meta: Meta<typeof RunsPage> = {
  title: 'Pages/Runs',
  component: RunsPage,
}
export default meta
type Story = StoryObj<typeof RunsPage>

export const Loaded: Story = pageStory(runsRoutes.loaded(), { url: '/runs' })
export const Empty: Story = pageStory(runsRoutes.empty(), { url: '/runs' })
export const Loading: Story = pageStory(runsRoutes.loading(), { url: '/runs' })
export const Error: Story = pageStory(runsRoutes.error(), { url: '/runs' })
