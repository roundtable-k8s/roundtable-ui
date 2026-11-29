import type { Meta, StoryObj } from '@storybook/react'
import { ScheduleDetailPage } from './ScheduleDetail'
import { pageStory } from '../test/pageStory'
import { scheduleDetailRoutes } from '../test/fixtures/pageApi'

const meta: Meta<typeof ScheduleDetailPage> = {
  title: 'Pages/ScheduleDetail',
  component: ScheduleDetailPage,
}
export default meta
type Story = StoryObj<typeof ScheduleDetailPage>

const route = { path: '/schedules/:namespace/:name', url: '/schedules/roundtable/morning-briefing' }
const routes = scheduleDetailRoutes('roundtable', 'morning-briefing')

export const Loaded: Story = pageStory(routes.loaded(), route)
/** The detail endpoint answers 404: the page's empty state. */
export const NotFound: Story = pageStory(routes.empty(), route)
export const Loading: Story = pageStory(routes.loading(), route)
export const Error: Story = pageStory(routes.error(), route)
