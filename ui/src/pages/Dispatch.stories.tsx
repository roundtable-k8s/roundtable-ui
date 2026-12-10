import type { Meta, StoryObj } from '@storybook/react'
import { DispatchPage } from './Dispatch'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof DispatchPage> = {
  title: 'Pages/Dispatch',
  component: DispatchPage,
}
export default meta
type Story = StoryObj<typeof DispatchPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/quests', expect: ['galahad (security)', 'tristan (infra)'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/quests' })
export const Loading: Story = pageStory({ state: 'loading', url: '/quests' })
export const Error: Story = pageStory({ state: 'error', url: '/quests', expect: ['Cannot load the knight roster: upstream unavailable'] })
