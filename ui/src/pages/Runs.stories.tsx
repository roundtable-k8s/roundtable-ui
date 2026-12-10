import type { Meta, StoryObj } from '@storybook/react'
import { RunsPage } from './Runs'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof RunsPage> = {
  title: 'Pages/Runs',
  component: RunsPage,
}
export default meta
type Story = StoryObj<typeof RunsPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/runs', expect: ['nightly-security-brief-x7k2', 'roundtable-k8s/roundtable-ui#742'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/runs' })
export const Loading: Story = pageStory({ state: 'loading', url: '/runs' })
export const Error: Story = pageStory({ state: 'error', url: '/runs', expect: ['Failed to load runs: upstream unavailable'] })
