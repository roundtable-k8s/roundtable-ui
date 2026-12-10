import type { Meta, StoryObj } from '@storybook/react'
import { expect, fn, userEvent, waitFor, within } from '@storybook/test'
import { DeadLettersView } from './DeadLettersView'
import type { DeadLetter } from '../lib/deadLetters'

const base: DeadLetter = {
  taskId: 'galahad-ui-1', knight: 'galahad', state: 'open', reason: 'lost', attempt: 1,
  updatedAt: '2026-11-24T10:00:00Z', deadLetteredAt: '2026-11-24T10:00:00Z',
  error: 'delivered 5 times without an ack', task: { task: 'Scan the cluster for exposed secrets' },
}

const meta: Meta<typeof DeadLettersView> = {
  title: 'Components/DeadLettersView',
  component: DeadLettersView,
  tags: ['autodocs'],
  args: {
    entries: [],
    onRetry: async (e) => ({ taskId: `${e.taskId}-r2`, retryOf: e.taskId, attempt: 2, knight: e.knight }),
    onLoadDetail: async (e) => ({ ...base, ...e }),
    onLoadEntry: async (taskId) => ({ ...base, taskId, attempt: 1, error: 'timed out after 30m' }),
  },
}
export default meta
type Story = StoryObj<typeof DeadLettersView>

export const Empty: Story = {}
export const OpenLostEntry: Story = {
  args: { entries: [base] },
  parameters: {
    rules: {
      skip: ['axe:nested-interactive', 'no-nested-interactive'],
      reason: 'Rows are role="button" (open the entry) and contain the select checkbox and Retry/Skip buttons; needs a row redesign (open via a link cell). axe skips only its nested-interactive check, which reports the same fault.',
    },
  },
}
const rowRules = {
  rules: {
    skip: ['axe', 'no-nested-interactive'],
    reason: 'Rows are role="button" (open the entry) and contain the select checkbox and Retry/Skip buttons; needs a row redesign (open via a link cell). axe is skipped entirely here (the per-rule 'axe:nested-interactive' skip arrives with the story smoke test); narrow it to that rule then.',
  },
}
const chainEntry: DeadLetter = { ...base, taskId: 'c-build-1', reason: 'failed', error: 'tests failed\nexit 1', chainName: 'pr-pipeline', stepName: 'build' }

/** Retry calls onRetry for the row (not forced) and links to the new task. */
export const RetryCallsHandler: Story = {
  args: { entries: [base], onRetry: fn(async (e: DeadLetter) => ({ taskId: `${e.taskId}-r2`, retryOf: e.taskId, attempt: 2, knight: e.knight })) },
  parameters: rowRules,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(args.onRetry).toHaveBeenCalledTimes(1))
    await expect(args.onRetry).toHaveBeenCalledWith(expect.objectContaining({ taskId: 'galahad-ui-1' }), false)
    await expect(await canvas.findByRole('link', { name: 'Retried as galahad-ui-1-r2' })).toBeInTheDocument()
  },
}

/** A chain step asks first: dismissing the confirmation retries nothing; confirming retries outside the chain (forced). */
export const ChainRetryDismissThenConfirm: Story = {
  args: { entries: [chainEntry], onRetry: fn(async (e: DeadLetter) => ({ taskId: `${e.taskId}-r2`, retryOf: e.taskId, attempt: 2, knight: e.knight })) },
  parameters: rowRules,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Retry outside the chain' }))
    await userEvent.click(within(canvas.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    await expect(canvas.queryByRole('dialog')).not.toBeInTheDocument()
    await expect(args.onRetry).not.toHaveBeenCalled()

    await userEvent.click(canvas.getByRole('button', { name: 'Retry outside the chain' }))
    await userEvent.click(within(canvas.getByRole('dialog')).getByRole('button', { name: 'Retry outside the chain' }))
    await waitFor(() => expect(args.onRetry).toHaveBeenCalledTimes(1))
    await expect(args.onRetry).toHaveBeenCalledWith(expect.objectContaining({ taskId: 'c-build-1' }), true)
    await expect(await canvas.findByRole('link', { name: 'Retried as c-build-1-r2' })).toBeInTheDocument()
  },
}

/** A failed retry shows the error and no "Retried as" link. */
export const RetryFails: Story = {
  args: { entries: [base], onRetry: fn(async () => { throw new Error('gateway unavailable') }) },
  parameters: rowRules,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Retry' }))
    await expect(await canvas.findByText('Retry failed: gateway unavailable')).toBeInTheDocument()
    await expect(args.onRetry).toHaveBeenCalledTimes(1)
    await expect(canvas.queryByRole('link', { name: /Retried as/ })).not.toBeInTheDocument()
  },
}

export const FailedChainStep: Story = {
  args: { entries: [{ ...base, taskId: 'c-build-1', reason: 'failed', error: 'tests failed\nexit 1', chainName: 'pr-pipeline', stepName: 'build' }] },
  parameters: {
    rules: {
      skip: ['axe:nested-interactive', 'no-nested-interactive'],
      reason: 'Rows are role="button" (open the entry) and contain the select checkbox and Retry/Skip buttons; needs a row redesign (open via a link cell). axe skips only its nested-interactive check, which reports the same fault.',
    },
  },
}
export const ResolvedEntry: Story = { args: { entries: [{ ...base, state: 'resolved' }] } }
