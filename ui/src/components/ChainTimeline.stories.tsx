import type { Meta, StoryObj } from '@storybook/react'
import { ChainTimeline } from './ChainTimeline'
import type { Chain, ChainStep } from '../lib/types'

const meta: Meta<typeof ChainTimeline> = {
  title: 'Components/ChainTimeline',
  component: ChainTimeline,
  tags: ['autodocs'],
}
export default meta
type Story = StoryObj<typeof ChainTimeline>

const NOW = Date.parse('2026-11-20T10:30:00Z')
const step = (over: Partial<ChainStep> & { name: string }): ChainStep => ({
  knight: 'galahad', domain: 'review', phase: 'Succeeded', startTime: null, completionTime: null,
  result: null, dependsOn: null, retryCount: 0, ...over,
})

const chain: Chain = {
  name: 'pr-pipeline-x7k2p', namespace: 'roundtable', phase: 'Running', currentStep: 'review-fix',
  startTime: '2026-11-20T10:00:00Z', completionTime: null,
  steps: [
    step({ name: 'plan', startTime: '2026-11-20T10:00:00Z', completionTime: '2026-11-20T10:05:00Z', costUSD: '0.2100' }),
    step({ name: 'implement', knight: 'rt-ui', startTime: '2026-11-20T10:05:00Z', completionTime: '2026-11-20T10:20:00Z', dependsOn: ['plan'], costUSD: '1.0350' }),
    step({
      name: 'review-fix', phase: 'Running', startTime: '2026-11-20T10:20:00Z', dependsOn: ['implement'],
      loop: {
        iteration: 2, maxIterations: 3, rounds: [
          { iteration: 1, steps: [step({ name: 'review', startTime: '2026-11-20T10:20:00Z', completionTime: '2026-11-20T10:25:00Z' })] },
          { iteration: 2, steps: [step({ name: 'review', phase: 'Running', startTime: '2026-11-20T10:25:00Z' })] },
        ],
      },
    }),
    step({ name: 'publish', phase: 'Pending', dependsOn: ['review-fix'] }),
    step({ name: 'notify', phase: 'Skipped', dependsOn: ['publish'], skipReason: 'WhenFalse' }),
  ],
}

export const Running: Story = { args: { chain, now: NOW } }

export const SelectedStep: Story = { args: { chain, now: NOW, selected: 'implement' } }

export const NoSteps: Story = { args: { chain: { ...chain, steps: [] }, now: NOW } }

export const NotStarted: Story = {
  args: {
    chain: { ...chain, phase: 'Pending', startTime: null, steps: chain.steps!.map((s) => ({ ...s, phase: 'Pending', startTime: null, completionTime: null, loop: undefined })) },
    now: NOW,
  },
}

export const LongStepNamesNarrow: Story = {
  args: {
    chain: {
      ...chain, phase: 'Succeeded', completionTime: '2026-11-20T10:30:00Z',
      steps: [
        step({ name: 'a-really-long-step-name-that-does-not-fit-in-the-label-column', startTime: '2026-11-20T10:00:00Z', completionTime: '2026-11-20T10:00:01Z', costUSD: '0.0001' }),
        step({ name: 'second-step', startTime: '2026-11-20T10:00:01Z', completionTime: '2026-11-20T10:30:00Z', costUSD: '123.4500', costNotional: true }),
      ],
    },
    now: NOW,
  },
  decorators: [(Story) => <div className="max-w-xl"><Story /></div>],
}
