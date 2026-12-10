import type { Meta, StoryObj } from '@storybook/react'
import { BriefingsPage } from './Briefings'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof BriefingsPage> = {
  title: 'Pages/Briefings',
  component: BriefingsPage,
}
export default meta
type Story = StoryObj<typeof BriefingsPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/chronicles', expect: ['2026-11-27', 'Morning briefing, 27 November 2026'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/chronicles' })
export const Loading: Story = pageStory({ state: 'loading', url: '/chronicles' })
export const Error: Story = pageStory({ state: 'error', url: '/chronicles', expect: ['Failed to load briefings: upstream unavailable'] })
