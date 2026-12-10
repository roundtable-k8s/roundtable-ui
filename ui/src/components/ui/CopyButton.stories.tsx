import type { Meta, StoryObj } from '@storybook/react'
import { expect, fireEvent, fn, userEvent, waitFor, within } from '@storybook/test'
import { CopyButton } from './index'
import { COPY_ERROR } from '../../hooks/useCopyToClipboard'

function stubClipboard(writeText: (t: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
}

const meta: Meta<typeof CopyButton> = { title: 'Primitives/CopyButton', component: CopyButton, tags: ['autodocs'], args: { text: 'kubectl get knights' } }
export default meta
type Story = StoryObj<typeof CopyButton>

export const Default: Story = { parameters: { expect: ['Copy'] } }
export const CustomLabels: Story = { parameters: { expect: ['Copy command'] }, args: { label: 'Copy command', copiedLabel: 'Copied!' } }
export const IconOnly: Story = { args: { iconOnly: true, ariaLabel: 'Copy snapshot name', iconClassName: 'w-3 h-3', className: 'text-gray-400 hover:text-roundtable-gold' } }
export const Disabled: Story = { parameters: { expect: ['Copy'] }, args: { disabled: true } }

export const Copied: Story = {
  parameters: { expect: ['Copy'] },
  play: async ({ canvasElement }) => {
    stubClipboard(() => Promise.resolve())
    const canvas = within(canvasElement)
    fireEvent.click(canvas.getByRole('button'))
    await expect(await canvas.findByText('Copied')).toBeInTheDocument()
  },
}
export const ClipboardDenied: Story = {
  parameters: { expect: ['Copy'] },
  play: async ({ canvasElement }) => {
    stubClipboard(() => Promise.reject(new DOMException('denied', 'NotAllowedError')))
    const canvas = within(canvasElement)
    fireEvent.click(canvas.getByRole('button'))
    await expect(await canvas.findByText(COPY_ERROR)).toBeInTheDocument()
  },
}

/** A disabled button copies nothing. */
export const DisabledDoesNotCopy: Story = {
  args: { disabled: true },
  play: async ({ canvasElement }) => {
    const writeText = fn(() => Promise.resolve())
    stubClipboard(writeText)
    const canvas = within(canvasElement)
    const button = canvas.getByRole('button')
    await expect(button).toBeDisabled()
    await userEvent.click(button, { pointerEventsCheck: 0 })
    await expect(writeText).not.toHaveBeenCalled()
    await expect(canvas.queryByText('Copied')).not.toBeInTheDocument()
  },
}

/** With onError, a denied write calls it with the message and shows no inline error. */
export const ClipboardDeniedOnError: Story = {
  args: { onError: fn() },
  play: async ({ canvasElement, args }) => {
    const writeText = fn(() => Promise.reject(new DOMException('denied', 'NotAllowedError')))
    stubClipboard(writeText)
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button'))
    await expect(writeText).toHaveBeenCalledWith('kubectl get knights')
    await waitFor(() => expect(args.onError).toHaveBeenCalledWith(COPY_ERROR))
    await expect(canvas.queryByText(COPY_ERROR)).not.toBeInTheDocument()
  },
}
