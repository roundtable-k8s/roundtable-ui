import type { Meta, StoryObj } from '@storybook/react'
import { TriggersPage } from './Triggers'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof TriggersPage> = {
  title: 'Pages/Triggers',
  component: TriggersPage,
}
export default meta
type Story = StoryObj<typeof TriggersPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/triggers', expect: ['3 triggers', 'pr-opened', 'docs-changed-on-the-main-branch-of-the-documentation-repository'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/triggers' })
export const Loading: Story = pageStory({ state: 'loading', url: '/triggers' })
export const Error: Story = pageStory({ state: 'error', url: '/triggers', expect: ['Failed to load triggers: upstream unavailable'] })
