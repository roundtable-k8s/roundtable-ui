import type { Meta, StoryObj } from '@storybook/react'
import { MissionDetailPage } from './MissionDetail'
import { pageStory } from '../test/pageStory'
import { missionDetailRoutes } from '../test/fixtures/pageApi'

const meta: Meta<typeof MissionDetailPage> = {
  title: 'Pages/MissionDetail',
  component: MissionDetailPage,
}
export default meta
type Story = StoryObj<typeof MissionDetailPage>

const route = { path: '/missions/:name', url: '/missions/harden-ingress' }
const routes = missionDetailRoutes('harden-ingress')

export const Loaded: Story = pageStory(routes.loaded(), route)
/** The detail endpoint answers 404: the page's empty state. */
export const NotFound: Story = pageStory(routes.empty(), route)
export const Loading: Story = pageStory(routes.loading(), route)
export const Error: Story = pageStory(routes.error(), route)
