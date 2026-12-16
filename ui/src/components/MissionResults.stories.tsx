import type { Meta, StoryObj } from '@storybook/react'
import { expect, userEvent, within } from '@storybook/test'
import { MissionResultsView } from './MissionResults'

const meta: Meta<typeof MissionResultsView> = {
  title: 'Components/MissionResults',
  component: MissionResultsView,
  tags: ['autodocs'],
  decorators: [(Story) => <div className="max-w-2xl"><Story /></div>],
}
export default meta
type Story = StoryObj<typeof MissionResultsView>

const answer = '## Ingress audit\n\nAll **12** public services were checked.\n\n- `api`: TLS 1.3 only\n- `ui`: missing HSTS header, fixed in [#42](https://github.com/example/repo/pull/42)'

/** A succeeded one-step mission: the answer once, as Markdown; the step repeats it, so it is left out. */
export const Succeeded: Story = {
  parameters: { expect: ['Ingress audit', 'missing HSTS header', 'Raw results'] },
  args: {
    data: {
      mission: 'harden-ingress', phase: 'CleaningUp',
      plan: { chains: ['audit'] }, costs: { totalUSD: '2.31' },
      chains: { audit: { output: answer, steps: [{ name: 'audit', output: answer }] } },
    },
  },
}

/** Raw results opened: the full document as JSON. */
export const RawOpen: Story = {
  ...Succeeded,
  parameters: { expect: ['Ingress audit', 'Raw results'] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Raw results' }))
    await expect(canvas.getByText(/"phase": "CleaningUp"/)).toBeVisible()
  },
}

/** A failed step: its error shows without expanding anything; the earlier step's output stays collapsed. */
export const FailedStep: Story = {
  parameters: { expect: ['test failed:', 'exit status 1: 3 tests failed', 'Step lint output'] },
  args: {
    data: {
      phase: 'CleaningUp',
      chains: { review: { output: '', steps: [
        { name: 'lint', output: 'No lint findings.' },
        { name: 'test', error: 'exit status 1: 3 tests failed (TestIngress, TestTLS, TestHSTS)' },
      ] } },
    },
  },
}

/** Several chains: each answer under its chain's name. */
export const SeveralChains: Story = {
  parameters: { expect: ['scan', 'fix', 'Found 3 outdated dependencies', 'Opened 3 pull requests'] },
  args: {
    data: {
      phase: 'CleaningUp',
      chains: {
        scan: { output: 'Found 3 outdated dependencies:\n\n1. `react`\n2. `vite`\n3. `eslint`', steps: [{ name: 'scan', output: 'Found 3 outdated dependencies:\n\n1. `react`\n2. `vite`\n3. `eslint`' }] },
        fix: { output: 'Opened 3 pull requests.', steps: [{ name: 'plan', output: 'Bump each in its own PR.' }, { name: 'apply', output: 'Opened 3 pull requests.' }] },
      },
    },
  },
}

/** A document without chains: a note, and the raw JSON behind the toggle. */
export const NoChains: Story = {
  parameters: { expect: ['No chain output in the results.', 'Raw results'] },
  args: { data: { summary: 'All 12 repositories scanned' } },
}
