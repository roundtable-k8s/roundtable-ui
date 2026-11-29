import type { Meta, StoryObj } from '@storybook/react'
import { TriggersPage } from './Triggers'
import { pageStory } from '../test/pageStory'
import { triggersRoutes } from '../test/fixtures/pageApi'

const meta: Meta<typeof TriggersPage> = {
  title: 'Pages/Triggers',
  component: TriggersPage,
}
export default meta
type Story = StoryObj<typeof TriggersPage>

export const Loaded: Story = pageStory(triggersRoutes.loaded(), { url: '/triggers' })
export const Empty: Story = pageStory(triggersRoutes.empty(), { url: '/triggers' })
export const Loading: Story = pageStory(triggersRoutes.loading(), { url: '/triggers' })
export const Error: Story = pageStory(triggersRoutes.error(), { url: '/triggers' })
