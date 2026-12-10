import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'
import { expect, fn, userEvent, within } from '@storybook/test'
import { Button, Drawer } from './index'

const meta: Meta<typeof Drawer> = {
  title: 'Primitives/Drawer',
  component: Drawer,
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen' },
  args: { label: 'Knight details', onClose: () => {}, children: <div className="p-6 text-gray-300 text-sm">Drawer body</div> },
}
export default meta
type Story = StoryObj<typeof Drawer>

export const Open: Story = { parameters: { expect: ['Drawer body'] } }
export const Narrow: Story = { parameters: { expect: ['Drawer body'] }, args: { widthClass: 'w-80' } }

function WithTrigger(args: Parameters<typeof Drawer>[0]) {
  const [open, setOpen] = useState(false)
  return (
    <div className="p-6">
      <Button onClick={() => setOpen(true)}>Open drawer</Button>
      {open && <Drawer {...args} onClose={() => { args.onClose(); setOpen(false) }} />}
    </div>
  )
}

/** Opened from a button: focus moves into the drawer, Escape closes it and focus returns to the button. */
export const FocusAndEscape: Story = {
  parameters: { expect: ['Open drawer'] },
  args: { onClose: fn() },
  render: (args) => <WithTrigger {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getByRole('button', { name: 'Open drawer' })
    await userEvent.click(trigger)
    const dialog = canvas.getByRole('dialog', { name: 'Knight details' })
    await expect(dialog).toContainElement(document.activeElement as HTMLElement)
    await userEvent.keyboard('{Escape}')
    await expect(args.onClose).toHaveBeenCalledTimes(1)
    await expect(canvas.queryByRole('dialog')).not.toBeInTheDocument()
    await expect(trigger).toHaveFocus()
  },
}

const body = (
  <div className="p-6 flex gap-2">
    <Button>Restart</Button>
    <Button>Snapshot</Button>
    <Button>Close panel</Button>
  </div>
)

function WithCloseButton(args: Parameters<typeof Drawer>[0]) {
  const [open, setOpen] = useState(false)
  const close = () => { args.onClose(); setOpen(false) }
  return (
    <div className="p-6">
      <Button onClick={() => setOpen(true)}>Open drawer</Button>
      {open && <Drawer {...args} onClose={close}><div className="p-6"><Button onClick={close}>Close panel</Button></div></Drawer>}
    </div>
  )
}

/** A button inside the drawer that calls onClose closes it and focus returns to the opener. */
export const CloseButton: Story = {
  args: { onClose: fn() },
  render: (args) => <WithCloseButton {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getByRole('button', { name: 'Open drawer' })
    await userEvent.click(trigger)
    await userEvent.click(canvas.getByRole('button', { name: 'Close panel' }))
    await expect(args.onClose).toHaveBeenCalledTimes(1)
    await expect(canvas.queryByRole('dialog')).not.toBeInTheDocument()
    await expect(trigger).toHaveFocus()
  },
}

/** Tab wraps from the last control to the first, Shift+Tab from the first to the last,
 *  and Tab pressed while focus is outside the open drawer goes to its first control. */
export const TabTrap: Story = {
  args: { onClose: fn(), children: body },
  render: (args) => <WithTrigger {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getByRole('button', { name: 'Open drawer' })
    await userEvent.click(trigger)
    const dialog = canvas.getByRole('dialog', { name: 'Knight details' })
    const first = within(dialog).getByRole('button', { name: 'Restart' })
    const last = within(dialog).getByRole('button', { name: 'Close panel' })
    await expect(first).toHaveFocus()
    await userEvent.tab({ shift: true })
    await expect(last).toHaveFocus()
    await userEvent.tab()
    await expect(first).toHaveFocus()
    await userEvent.tab()
    await expect(within(dialog).getByRole('button', { name: 'Snapshot' })).toHaveFocus()
    trigger.focus()
    await userEvent.tab()
    await expect(first).toHaveFocus()
    await expect(args.onClose).not.toHaveBeenCalled()
  },
}

/** A click on the dimmed backdrop closes the drawer and focus returns to the opener. */
export const BackdropClickCloses: Story = {
  args: { onClose: fn() },
  render: (args) => <WithTrigger {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getByRole('button', { name: 'Open drawer' })
    await userEvent.click(trigger)
    const dialog = canvas.getByRole('dialog', { name: 'Knight details' })
    const backdrop = dialog.previousElementSibling as HTMLElement
    await userEvent.click(backdrop)
    await expect(args.onClose).toHaveBeenCalledTimes(1)
    await expect(canvas.queryByRole('dialog')).not.toBeInTheDocument()
    await expect(trigger).toHaveFocus()
  },
}
