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
