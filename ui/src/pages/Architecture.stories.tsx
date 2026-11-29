import type { Meta, StoryObj } from '@storybook/react'
import { ArchitecturePage } from './Architecture'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof ArchitecturePage> = {
  title: 'Pages/Architecture',
  component: ArchitecturePage,
}
export default meta
type Story = StoryObj<typeof ArchitecturePage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/architecture' })
export const Empty: Story = pageStory({ state: 'empty', url: '/architecture' })
export const Loading: Story = pageStory({ state: 'loading', url: '/architecture' })
export const Error: Story = pageStory({ state: 'error', url: '/architecture' })
