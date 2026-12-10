import type { Meta, StoryObj } from '@storybook/react'
import { ChainsPage } from './Chains'
import { pageStory } from '../test/pageStory'
import { chainListReply, pageChains } from '../test/fixtures/pageApi'

const meta: Meta<typeof ChainsPage> = {
  title: 'Pages/Chains',
  component: ChainsPage,
}
export default meta
type Story = StoryObj<typeof ChainsPage>

export const Loaded: Story = pageStory({ state: 'loaded', url: '/chains', expect: ['6 chains', 'deploy-roundtable-ui', '$3.20'] })
export const Empty: Story = pageStory({ state: 'empty', url: '/chains' })
export const Loading: Story = pageStory({ state: 'loading', url: '/chains' })
export const Error: Story = pageStory({ state: 'error', url: '/chains', expect: ['Failed to load chains: upstream unavailable'] })
/** The list is cut short: X-Total-Count says 731 chains match, so the page shows "showing 6 of 731". */
export const Truncated: Story = pageStory({
  state: 'loaded', url: '/chains',
  routes: { '/api/chains': () => chainListReply(pageChains(), 731) },
})
