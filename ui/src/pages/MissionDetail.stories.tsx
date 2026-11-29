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

export const Loaded: Story = pageStory({ state: 'loaded', ...route })
/** The detail endpoint answers 404: the page's empty state. */
export const NotFound: Story = pageStory({ state: 'empty', ...route })
export const Loading: Story = pageStory({ state: 'loading', ...route })
export const Error: Story = pageStory({ state: 'error', ...route })
