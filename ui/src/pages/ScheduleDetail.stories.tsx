import type { Meta, StoryObj } from '@storybook/react'
import { ScheduleDetailPage } from './ScheduleDetail'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof ScheduleDetailPage> = {
  title: 'Pages/ScheduleDetail',
  component: ScheduleDetailPage,
}
export default meta
type Story = StoryObj<typeof ScheduleDetailPage>

const route = { path: '/schedules/:namespace/:name', url: '/schedules/roundtable-work/deploy-roundtable-ui' }

export const Loaded: Story = pageStory({ state: 'loaded', ...route })
/** The detail endpoint answers 404: the page's empty state. */
export const NotFound: Story = pageStory({ state: 'empty', ...route })
export const Loading: Story = pageStory({ state: 'loading', ...route })
export const Error: Story = pageStory({ state: 'error', ...route })
