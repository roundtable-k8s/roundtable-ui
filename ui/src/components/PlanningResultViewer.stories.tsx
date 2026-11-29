import type { Meta, StoryObj } from '@storybook/react'
import { PlanningResultViewer } from './PlanningResultViewer'

const meta: Meta<typeof PlanningResultViewer> = {
  title: 'Components/PlanningResultViewer',
  component: PlanningResultViewer,
  tags: ['autodocs'],
  decorators: [(Story) => <div className="max-w-md"><Story /></div>],
}
export default meta
type Story = StoryObj<typeof PlanningResultViewer>

const complete = {
  completedAt: '2026-11-20T10:00:00Z', chainsGenerated: 2, knightsGenerated: 1, skillsGenerated: 3,
  reasoning: 'The objective splits into a review chain and a docs chain; one new knight covers the docs domain.',
  rawOutput: '{"chains":[{"name":"review","steps":[{"name":"scan","knight":"galahad"}]}],"knights":[{"name":"scribe"}]}',
}

export const Complete: Story = { args: { result: complete } }

export const ZeroCounts: Story = {
  args: { result: { completedAt: '2026-11-20T10:00:00Z', chainsGenerated: 0, knightsGenerated: 0, skillsGenerated: 0 } },
}

export const Failed: Story = {
  args: { result: { completedAt: '2026-11-20T10:00:00Z', chainsGenerated: 0, knightsGenerated: 0, skillsGenerated: 0, error: 'planner returned invalid JSON: unexpected end of input' } },
}

export const LongTextAndNonJsonOutput: Story = {
  args: {
    result: {
      ...complete,
      reasoning: 'Very long reasoning. '.repeat(60),
      rawOutput: 'not json at all\n' + 'x'.repeat(400),
    },
  },
}
