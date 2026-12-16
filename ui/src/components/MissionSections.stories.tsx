import type { Meta, StoryObj } from '@storybook/react'
import { MissionResults, KnightStatusList, ChainStatusList } from './MissionSections'
import { stubFetch } from '../test/storyFetch'

const meta: Meta = {
  title: 'Components/MissionSections',
  tags: ['autodocs'],
  decorators: [(Story) => <div className="max-w-md"><Story /></div>],
}
export default meta
type Story = StoryObj

const URL = '/api/missions/audit-sweep/results'

export const Results: Story = {
  render: () => <MissionResults name="audit-sweep" />,
  decorators: [stubFetch({ [URL]: { json: { phase: 'CleaningUp', chains: { audit: { output: '**All 12 repositories scanned.** One low finding: `api` has an outdated dependency.', steps: [] } } } } })],
}
export const ResultsLoading: Story = {
  render: () => <MissionResults name="audit-sweep" />,
  decorators: [stubFetch({ [URL]: 'pending' })],
}
export const ResultsNotStored: Story = {
  render: () => <MissionResults name="audit-sweep" />,
  decorators: [stubFetch({ [URL]: { status: 404, body: 'not found' } })],
}
export const ResultsError: Story = {
  render: () => <MissionResults name="audit-sweep" />,
  decorators: [stubFetch({ [URL]: { status: 500, body: 'results store unavailable' } })],
}
export const ResultsLarge: Story = {
  render: () => <MissionResults name="audit-sweep" />,
  decorators: [stubFetch({ [URL]: { json: { chains: { audit: { output: Array.from({ length: 80 }, (_, i) => `${i + 1}. ${'long result text '.repeat(8)}`).join('\n') } } } } })],
}

export const Knights: Story = {
  render: () => (
    <KnightStatusList statuses={[
      { name: 'galahad', ready: true, tasksCompleted: 42, ephemeral: false },
      { name: 'lancelot', ready: false, tasksCompleted: 0, ephemeral: true },
    ]} />
  ),
}
export const KnightsEmpty: Story = { parameters: { rules: { skip: ['visible-content'], reason: 'The knight list renders nothing when there are no statuses.' } }, render: () => <KnightStatusList statuses={[]} /> }

export const Chains: Story = {
  render: () => (
    <ChainStatusList chainHref={(c) => `/chains?chain=${c.chainCRName}`} statuses={[
      { name: 'pr-pipeline', chainCRName: 'pr-pipeline-x7k2p', phase: 'Succeeded', costUSD: '1.2450', tokens: { input: 182000, output: 24500 } },
      { name: 'doc-sweep', chainCRName: 'doc-sweep-abc12', phase: 'Running', costUSD: '0.4000', notionalCostUSD: '0.4000', tokens: { input: 9000, output: 1200 } },
      { name: 'no-cost-data', chainCRName: 'no-cost-data-q1', phase: 'Pending' },
    ]} />
  ),
}
export const ChainsPlainNamesLong: Story = {
  render: () => (
    <ChainStatusList statuses={[
      { name: 'a-chain-with-an-extremely-long-display-name-for-wrapping', chainCRName: 'a-chain-with-an-extremely-long-display-name-for-wrapping-x7k2p', phase: 'Failed', costUSD: '123.4567', tokens: { input: 1234567, output: 89012 } },
    ]} />
  ),
}
export const ChainsEmpty: Story = { parameters: { rules: { skip: ['visible-content'], reason: 'The chain list renders nothing when there are no statuses.' } }, render: () => <ChainStatusList statuses={[]} /> }
