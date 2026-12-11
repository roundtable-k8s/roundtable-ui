import type { Meta, StoryObj } from '@storybook/react'
import { FleetPage } from './Fleet'
import { pageStory } from '../test/pageStory'

const meta: Meta<typeof FleetPage> = {
  title: 'Pages/Fleet',
  component: FleetPage,
}
export default meta
type Story = StoryObj<typeof FleetPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/fleet', expect: ['2/5 knights seated', 'galahad', 'Security analyst: CVE triage'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/fleet' })
export const Loading: Story = pageStory({ state: 'loading', url: '/fleet' })
export const Error: Story = pageStory({ state: 'error', url: '/fleet', expect: ['upstream unavailable'] })

export const QueuesTab: Story = pageStory({ state: 'loaded', url: '/fleet?tab=queues', expect: ['6 pending · 5 in flight', 'lancelot-consumer'] })
