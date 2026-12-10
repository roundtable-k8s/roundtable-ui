import type { Meta, StoryObj } from '@storybook/react'
import { SchedulesPage } from './Schedules'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof SchedulesPage> = {
  title: 'Pages/Schedules',
  component: SchedulesPage,
}
export default meta
type Story = StoryObj<typeof SchedulesPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/schedules', expect: ['5 schedules', 'nightly-security-brief', 'At 04:00 every day'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/schedules' })
export const Loading: Story = pageStory({ state: 'loading', url: '/schedules' })
export const Error: Story = pageStory({ state: 'error', url: '/schedules', expect: ['Failed to load schedules: upstream unavailable'] })
export const TriggersTab: Story = pageStory({ state: 'loaded', url: '/schedules?tab=triggers' })
export const TriggersTabEmpty: Story = pageStory({ state: 'empty', url: '/schedules?tab=triggers' })
