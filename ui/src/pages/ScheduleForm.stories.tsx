import type { Meta, StoryObj } from '@storybook/react'
import { ScheduleFormPage } from './ScheduleForm'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof ScheduleFormPage> = {
  title: 'Pages/ScheduleForm',
  component: ScheduleFormPage,
}
export default meta
type Story = StoryObj<typeof ScheduleFormPage>

const NEW = { url: '/schedules/new', path: '/schedules/new' }
const EDIT = { url: '/schedules/roundtable-work/deploy-roundtable-ui/edit', path: '/schedules/:namespace/:name/edit' }

/** New schedule, with the fleet's tables, knights and chains to pick from. */
export const Loaded: Story = pageStory({ state: 'loaded', ...NEW, expect: ['New schedule', 'galahad'] })
/** Editing an existing schedule: the form is filled from GET /api/schedules/:namespace/:name. */
export const Edit: Story = pageStory({ state: 'loaded', ...EDIT })
export const Empty: Story = pageStory({ state: 'empty', ...NEW })
export const Loading: Story = pageStory({ state: 'loading', ...EDIT })
export const Error: Story = pageStory({ state: 'error', ...EDIT, expect: ['Failed to load the schedule: upstream unavailable'] })
