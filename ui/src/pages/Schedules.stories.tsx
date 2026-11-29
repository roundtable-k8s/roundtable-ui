import type { Meta, StoryObj } from '@storybook/react'
import { SchedulesPage } from './Schedules'
import { pageStory } from '../test/pageStory'
import { schedulesRoutes } from '../test/fixtures/pageApi'

const meta: Meta<typeof SchedulesPage> = {
  title: 'Pages/Schedules',
  component: SchedulesPage,
}
export default meta
type Story = StoryObj<typeof SchedulesPage>

export const Loaded: Story = pageStory(schedulesRoutes.loaded(), { url: '/schedules' })
export const Empty: Story = pageStory(schedulesRoutes.empty(), { url: '/schedules' })
export const Loading: Story = pageStory(schedulesRoutes.loading(), { url: '/schedules' })
export const Error: Story = pageStory(schedulesRoutes.error(), { url: '/schedules' })
