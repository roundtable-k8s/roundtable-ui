import type { Meta, StoryObj } from '@storybook/react'
import { Rocket } from 'lucide-react'
import { useState } from 'react'
import { expect, fn, userEvent, within } from '@storybook/test'
import { Button, Modal } from './index'

const meta: Meta<typeof Modal> = {
  title: 'Primitives/Modal',
  component: Modal,
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen' },
  args: { title: 'Create mission', onClose: () => {}, children: <div className="p-6 text-gray-300 text-sm">Modal body</div> },
}
export default meta
type Story = StoryObj<typeof Modal>

export const Open: Story = { parameters: { expect: ['Create mission', 'Modal body'] } }
export const WithIcon: Story = { parameters: { expect: ['Create mission'] }, args: { icon: <Rocket className="w-5 h-5 text-roundtable-gold" /> } }
/** Escape does nothing, e.g. while a form has unsaved state. */
export const EscapeDisabled: Story = { parameters: { expect: ['Modal body'] }, args: { closeOnEscape: false } }

function WithTrigger(args: Parameters<typeof Modal>[0]) {
  const [open, setOpen] = useState(false)
  return (
    <div className="p-6">
      <Button onClick={() => setOpen(true)}>Open modal</Button>
      {open && <Modal {...args} onClose={() => { args.onClose(); setOpen(false) }} />}
    </div>
  )
}

/** Opened from a button: focus moves into the dialog, Escape closes it and focus returns to the button. */
export const FocusAndEscape: Story = {
  parameters: { expect: ['Open modal'] },
  args: { onClose: fn() },
  render: (args) => <WithTrigger {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getByRole('button', { name: 'Open modal' })
    await userEvent.click(trigger)
    const dialog = canvas.getByRole('dialog', { name: 'Create mission' })
    await expect(dialog).toContainElement(document.activeElement as HTMLElement)
    await userEvent.keyboard('{Escape}')
    await expect(args.onClose).toHaveBeenCalledTimes(1)
    await expect(canvas.queryByRole('dialog')).not.toBeInTheDocument()
    await expect(trigger).toHaveFocus()
  },
}

/** With closeOnEscape false, Escape leaves the dialog open. */
export const EscapeIgnored: Story = {
  parameters: { expect: ['Modal body'] },
  args: { closeOnEscape: false, onClose: fn() },
  play: async ({ canvasElement, args }) => {
    await userEvent.keyboard('{Escape}')
    await expect(args.onClose).not.toHaveBeenCalled()
    await expect(within(canvasElement).getByRole('dialog')).toBeInTheDocument()
  },
}

const twoButtons = (
  <div className="p-6 flex gap-2">
    <Button>Save draft</Button>
    <Button>Launch</Button>
  </div>
)

/** The X button calls onClose and focus returns to the opener. */
export const CloseButton: Story = {
  args: { onClose: fn() },
  render: (args) => <WithTrigger {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getByRole('button', { name: 'Open modal' })
    await userEvent.click(trigger)
    await userEvent.click(canvas.getByRole('button', { name: 'Close' }))
    await expect(args.onClose).toHaveBeenCalledTimes(1)
    await expect(canvas.queryByRole('dialog')).not.toBeInTheDocument()
    await expect(trigger).toHaveFocus()
  },
}

/** Tab wraps from the last control to the first, Shift+Tab from the first to the last,
 *  and Tab pressed while focus is outside the open dialog goes to its first control. */
export const TabTrap: Story = {
  args: { onClose: fn(), children: twoButtons },
  render: (args) => <WithTrigger {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getByRole('button', { name: 'Open modal' })
    await userEvent.click(trigger)
    const dialog = canvas.getByRole('dialog', { name: 'Create mission' })
    const first = within(dialog).getByRole('button', { name: 'Close' })
    const last = within(dialog).getByRole('button', { name: 'Launch' })
    await expect(first).toHaveFocus()
    await userEvent.tab()
    await expect(within(dialog).getByRole('button', { name: 'Save draft' })).toHaveFocus()
    await userEvent.tab()
    await expect(last).toHaveFocus()
    await userEvent.tab()
    await expect(first).toHaveFocus()
    await userEvent.tab({ shift: true })
    await expect(last).toHaveFocus()
    trigger.focus()
    await userEvent.tab()
    await expect(first).toHaveFocus()
    await expect(args.onClose).not.toHaveBeenCalled()
  },
}

/** A click on the dimmed backdrop does not close the modal (it would discard form state). */
export const BackdropClickIgnored: Story = {
  args: { onClose: fn() },
  play: async ({ canvasElement, args }) => {
    const dialog = within(canvasElement).getByRole('dialog')
    await userEvent.click(dialog.parentElement as HTMLElement)
    await expect(args.onClose).not.toHaveBeenCalled()
    await expect(dialog).toBeInTheDocument()
  },
}
