import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'
import { expect, fn, userEvent, within } from '@storybook/test'
import { TableSelect } from './index'

const meta: Meta<typeof TableSelect> = {
  tags: ['autodocs'],
  title: 'Primitives/TableSelect',
  component: TableSelect,
}
export default meta
type Story = StoryObj<typeof TableSelect>

function Controlled({ tables, initial = '' }: { tables: string[]; initial?: string }) {
  const [value, setValue] = useState(initial)
  return <TableSelect tables={tables} value={value} onChange={setValue} />
}

export const AllTables: Story = { parameters: { expect: ['All tables', 'personal'] }, render: () => <Controlled tables={['personal', 'roundtable-dev']} /> }
export const OneSelected: Story = { parameters: { expect: ['personal', 'roundtable-dev'] }, render: () => <Controlled tables={['personal', 'roundtable-dev']} initial="personal" /> }

/** Picking a table calls onChange with its name; "All tables" with an empty string. */
export const ChangeCallsOnChange: Story = {
  args: { tables: ['personal', 'roundtable-dev'], value: '', onChange: fn() },
  play: async ({ canvasElement, args }) => {
    const select = within(canvasElement).getByRole('combobox', { name: 'Table' })
    await userEvent.selectOptions(select, 'roundtable-dev')
    await expect(args.onChange).toHaveBeenLastCalledWith('roundtable-dev')
  },
}

/** A table named in the URL but not listed stays selectable. */
export const UnlistedValue: Story = {
  args: { tables: ['personal'], value: 'archived', onChange: fn() },
  play: async ({ canvasElement, args }) => {
    const select = within(canvasElement).getByRole('combobox', { name: 'Table' })
    await expect(select).toHaveValue('archived')
    await userEvent.selectOptions(select, '')
    await expect(args.onChange).toHaveBeenLastCalledWith('')
  },
}

/** Controlled: the selection follows the user's choice. */
export const SelectsTable: Story = {
  render: () => <Controlled tables={['personal', 'roundtable-dev']} />,
  play: async ({ canvasElement }) => {
    const select = within(canvasElement).getByRole('combobox', { name: 'Table' })
    await expect(select).toHaveValue('')
    await userEvent.selectOptions(select, 'personal')
    await expect(select).toHaveValue('personal')
  },
}

/** A single table renders no select. */
export const SingleTableHidden: Story = {
  parameters: { rules: { skip: ['visible-content'], reason: 'With one table there is nothing to choose, so the select renders nothing.' } },
  args: { tables: ['personal'], value: '', onChange: fn() },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('combobox')).not.toBeInTheDocument()
  },
}
