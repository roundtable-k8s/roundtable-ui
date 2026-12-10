import type { Meta, StoryObj } from '@storybook/react'
import { userEvent, within } from '@storybook/test'
import { RunNow } from './RunNow'
import { stubFetch } from '../test/storyFetch'

const meta: Meta<typeof RunNow> = {
  title: 'Components/RunNow',
  component: RunNow,
  tags: ['autodocs'],
  args: { chain: 'pr-pipeline', namespace: 'roundtable' },
  decorators: [(Story) => <div className="max-w-xl"><Story /></div>],
}
export default meta
type Story = StoryObj<typeof RunNow>

const click = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  await userEvent.click(within(canvasElement).getByRole('button', { name: /run now/i }))
}

export const Idle: Story = {}

export const Started: Story = {
  decorators: [stubFetch({
    '/api/chains/pr-pipeline/run': { method: 'POST', reply: { json: { run: 'pr-pipeline-x7k2p', namespace: 'roundtable', phase: 'Running' } } },
    '/api/chains/runs/roundtable/pr-pipeline-x7k2p': { json: { run: 'pr-pipeline-x7k2p', namespace: 'roundtable', phase: 'Running' } },
  })],
  play: click,
}

export const Starting: Story = {
  decorators: [stubFetch({ '/api/chains/pr-pipeline/run': { method: 'POST', reply: 'pending' } })],
  play: click,
}

export const Failed: Story = {
  decorators: [stubFetch({ '/api/chains/pr-pipeline/run': { method: 'POST', reply: { status: 409, body: 'chain is already running with this input' } } })],
  play: click,
}

export const LongChainName: Story = {
  args: { chain: 'a-chain-with-a-rather-long-name-for-the-input-label' },
  decorators: [stubFetch({ '/api/chains/a-chain-with-a-rather-long-name-for-the-input-label/run': { method: 'POST', reply: { json: { run: 'a-chain-with-a-rather-long-name-for-the-input-label-x7k2p', namespace: 'roundtable', phase: 'Pending' } } } })],
  play: click,
}
