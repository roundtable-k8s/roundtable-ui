import type { Meta, StoryObj } from '@storybook/react'
import { expect, within } from '@storybook/test'
import { Field, SelectInput, TextArea, TextInput } from './Form'

const meta: Meta<typeof Field> = {
  tags: ['autodocs'],
  title: 'Primitives/Form',
  component: Field,
}
export default meta
type Story = StoryObj<typeof Field>

/** The hint shows; the control is labelled and not marked invalid. */
export const WithHint: Story = {
  parameters: { expect: ['Name', 'Lower-case letters and dashes.'] },
  render: () => <Field id="n" label="Name" hint="Lower-case letters and dashes."><TextInput id="n" placeholder="morning-digest" /></Field>,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const input = canvas.getByLabelText('Name')
    await expect(canvas.getByText('Lower-case letters and dashes.')).toBeInTheDocument()
    await expect(input).not.toHaveAttribute('aria-invalid')
    await expect(input).not.toHaveAttribute('aria-describedby')
    await expect(canvas.queryByRole('alert')).not.toBeInTheDocument()
  },
}
/** The error replaces the hint, is announced, and describes the invalid control. */
export const WithError: Story = {
  parameters: { expect: ['Name is required'] },
  render: () => <Field id="n" label="Name" hint="Lower-case letters and dashes." error="Name is required"><TextInput id="n" error="Name is required" /></Field>,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const input = canvas.getByLabelText('Name')
    const alert = canvas.getByRole('alert')
    await expect(alert).toHaveTextContent('Name is required')
    await expect(canvas.queryByText('Lower-case letters and dashes.')).not.toBeInTheDocument()
    await expect(input).toHaveAttribute('aria-invalid', 'true')
    await expect(input).toHaveAttribute('aria-describedby', alert.id)
    await expect(input).toHaveAccessibleDescription('Name is required')
  },
}
/** TextArea and SelectInput wire the error the same way, including a custom error id. */
export const ErrorOnTextAreaAndSelect: Story = {
  parameters: { expect: ['Objective is required', 'Pick a table'] },
  render: () => (
    <div className="space-y-4">
      <Field id="o" label="Objective" error="Objective is required"><TextArea id="o" rows={2} error="Objective is required" /></Field>
      <Field id="t" label="Table" error="Pick a table" errorId="table-err">
        <SelectInput id="t" error="Pick a table" errorId="table-err"><option value="">-</option><option>personal</option></SelectInput>
      </Field>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const area = canvas.getByLabelText('Objective')
    await expect(area).toHaveAttribute('aria-invalid', 'true')
    await expect(area).toHaveAttribute('aria-describedby', 'o-error')
    await expect(area).toHaveAccessibleDescription('Objective is required')
    const select = canvas.getByLabelText('Table')
    await expect(select).toHaveAttribute('aria-invalid', 'true')
    await expect(select).toHaveAttribute('aria-describedby', 'table-err')
    await expect(select).toHaveAccessibleDescription('Pick a table')
  },
}
export const LargeLabel: Story = {
  parameters: { expect: ['Objective'] },
  render: () => <Field id="n" label="Objective" size="sm"><TextArea id="n" rows={3} /></Field>,
}
export const Select: Story = {
  parameters: { expect: ['personal', 'roundtable-dev'] },
  render: () => <Field id="s" label="Table"><SelectInput id="s"><option>personal</option><option>roundtable-dev</option></SelectInput></Field>,
}
export const IndigoTone: Story = {
  parameters: { expect: ['Planner timeout'] },
  render: () => <Field id="p" label="Planner timeout"><TextInput id="p" tone="indigo" size="sm" /></Field>,
}
