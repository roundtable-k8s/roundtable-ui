import type { Meta, StoryObj } from '@storybook/react'
import { expect, userEvent, within } from '@storybook/test'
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
  play: async (ctx) => {
    await click(ctx)
    const canvas = within(ctx.canvasElement)
    await expect(await canvas.findByRole('link', { name: 'pr-pipeline-x7k2p' })).toHaveAttribute('href', '/chains?chain=pr-pipeline-x7k2p')
    await expect(canvas.getByTestId('run-phase')).toHaveTextContent('Running')
    await expect(canvas.queryByRole('alert')).not.toBeInTheDocument()
  },
}

export const Starting: Story = {
  decorators: [stubFetch({ '/api/chains/pr-pipeline/run': { method: 'POST', reply: 'pending' } })],
  play: async (ctx) => {
    await click(ctx)
    await expect(await within(ctx.canvasElement).findByRole('button', { name: /starting/i })).toBeDisabled()
  },
}

export const Failed: Story = {
  decorators: [stubFetch({ '/api/chains/pr-pipeline/run': { method: 'POST', reply: { status: 409, body: 'chain is already running with this input' } } })],
  play: async (ctx) => {
    await click(ctx)
    const canvas = within(ctx.canvasElement)
    await expect(await canvas.findByRole('alert')).toHaveTextContent('chain is already running with this input')
    await expect(canvas.getByRole('button', { name: /run now/i })).toBeEnabled()
    await expect(canvas.queryByRole('link')).not.toBeInTheDocument()
  },
}

export const LongChainName: Story = {
  args: { chain: 'a-chain-with-a-rather-long-name-for-the-input-label' },
  decorators: [stubFetch({ '/api/chains/a-chain-with-a-rather-long-name-for-the-input-label/run': { method: 'POST', reply: { json: { run: 'a-chain-with-a-rather-long-name-for-the-input-label-x7k2p', namespace: 'roundtable', phase: 'Pending' } } } })],
  play: async (ctx) => {
    await click(ctx)
    await expect(await within(ctx.canvasElement).findByRole('link', { name: 'a-chain-with-a-rather-long-name-for-the-input-label-x7k2p' })).toBeInTheDocument()
  },
}
