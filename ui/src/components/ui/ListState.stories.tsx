import type { Meta, StoryObj } from '@storybook/react'
import { Users } from 'lucide-react'
import { expect, fn, userEvent, within } from '@storybook/test'
import { ListState } from './index'

const meta: Meta<typeof ListState> = {
  title: 'Primitives/ListState',
  component: ListState,
  tags: ['autodocs'],
  args: { what: 'knights', emptyTitle: 'No knights yet', emptySub: 'Create a Knight resource to see it here.', icon: Users, loading: false, count: 0 },
}
export default meta
type Story = StoryObj<typeof ListState>

const list = <ul className="text-gray-300 text-sm"><li>galahad</li><li>lancelot</li></ul>

export const Loading: Story = { parameters: { expect: ['Loading knights…'] }, args: { loading: true } }
export const Empty: Story = { parameters: { expect: ['No knights yet'] } }
export const EmptyWithExtra: Story = { parameters: { expect: ['Extra hint below the empty state'] }, args: { emptyExtra: <p className="text-center text-gray-400 text-sm">Extra hint below the empty state</p> } }
export const ErrorNoData: Story = { parameters: { expect: ['Failed to load knights: connection refused'] }, args: { error: 'connection refused', onRetry: () => {} } }
export const ErrorWithData: Story = { parameters: { expect: ['connection refused', 'galahad'] }, args: { error: 'connection refused', count: 2, children: list } }
export const Loaded: Story = { parameters: { expect: ['galahad', 'lancelot'] }, args: { count: 2, children: list } }

/** Retry in the error banner calls onRetry. */
export const RetryCallsOnRetry: Story = {
  args: { error: 'connection refused', onRetry: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(/Failed to load knights: connection refused/)).toBeInTheDocument()
    await userEvent.click(canvas.getByRole('button', { name: 'Retry' }))
    await expect(args.onRetry).toHaveBeenCalledTimes(1)
  },
}

/** With data already shown, the error banner offers no Retry. */
export const NoRetryWithData: Story = {
  args: { error: 'connection refused', count: 2, children: list, onRetry: fn() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    await expect(canvas.getByText('galahad')).toBeInTheDocument()
  },
}
