import type { Meta, StoryObj } from '@storybook/react'
import { MissionDetailPage } from './MissionDetail'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof MissionDetailPage> = {
  title: 'Pages/MissionDetail',
  component: MissionDetailPage,
}
export default meta
type Story = StoryObj<typeof MissionDetailPage>

const route = { path: '/missions/:name', url: '/missions/harden-ingress' }

export const Loaded: Story = pageStory({ state: 'loaded', ...route, expect: ['Audit and tighten the ingress rules of every public service.', '$2.31 / $10.00'] })
/** The detail endpoint answers 404: the page's empty state. */
export const NotFound: Story = pageStory({ state: 'empty', ...route, expect: ['No mission named harden-ingress.'] })
export const Loading: Story = pageStory({ state: 'loading', ...route })
export const Error: Story = pageStory({ state: 'error', ...route, expect: ['Failed to load mission: upstream unavailable'] })
