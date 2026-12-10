import type { Meta, StoryObj } from '@storybook/react'
import { ArchitecturePage } from './Architecture'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof ArchitecturePage> = {
  title: 'Pages/Architecture',
  component: ArchitecturePage,
}
export default meta
type Story = StoryObj<typeof ArchitecturePage>

// No Empty story: the page has no list of its own; with empty answers it looks like Loaded.
export const Loaded: Story = pageStory({ state: 'loaded', url: '/architecture', expect: ['Connected'] })
export const Loading: Story = pageStory({ state: 'loading', url: '/architecture' })
export const Error: Story = pageStory({ state: 'error', url: '/architecture', expect: ['Failed to load architecture data: upstream unavailable'] })
