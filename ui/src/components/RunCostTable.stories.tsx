import type { Meta, StoryObj } from '@storybook/react'
import { RunCostTable } from './RunCostTable'
import type { Chain } from '../lib/types'

const meta: Meta<typeof RunCostTable> = {
  title: 'Components/RunCostTable',
  component: RunCostTable,
  tags: ['autodocs'],
}
export default meta
type Story = StoryObj<typeof RunCostTable>

const chain: Chain = {
  name: 'pr-pipeline-x7k2p', namespace: 'roundtable', phase: 'Succeeded', currentStep: '',
  startTime: '2026-11-20T10:00:00Z', completionTime: '2026-11-20T10:30:00Z',
  costUSD: '1.2450', tokens: { input: 182000, output: 24500 },
  steps: [
    { name: 'plan', knight: 'galahad', domain: 'review', phase: 'Succeeded', startTime: '2026-11-20T10:00:00Z', completionTime: '2026-11-20T10:05:00Z', result: null, dependsOn: null, retryCount: 0, costUSD: '0.2100', tokens: { input: 40000, output: 5000 } },
    { name: 'implement', knight: 'rt-ui', domain: 'ui', phase: 'Succeeded', startTime: '2026-11-20T10:05:00Z', completionTime: '2026-11-20T10:25:00Z', result: null, dependsOn: ['plan'], retryCount: 0, costUSD: '1.0350', tokens: { input: 142000, output: 19500 } },
  ],
}

export const Default: Story = { args: { chain } }

export const MissingCostData: Story = {
  args: {
    chain: {
      ...chain, costUSD: undefined, tokens: undefined,
      steps: chain.steps!.map((s) => ({ ...s, costUSD: undefined, tokens: undefined })),
    },
  },
}

export const NoSteps: Story = { args: { chain: { ...chain, steps: [], costUSD: undefined, tokens: undefined } } }

export const ManySteps: Story = {
  args: {
    chain: {
      ...chain,
      steps: Array.from({ length: 30 }, (_, i) => ({
        ...chain.steps![i % 2], name: `review-each-with-a-rather-long-step-name-${i + 1}`, knight: 'lancelot-the-very-long-knight-name',
      })),
    },
  },
  decorators: [(Story) => <div className="max-w-md"><Story /></div>],
}
