import type { Meta, StoryObj } from '@storybook/react'
import { expect, userEvent, waitFor, within } from '@storybook/test'
import { Tabs } from './Tabs'

const tabs = [{ id: 'runs', label: 'Run history' }, { id: 'yaml', label: 'YAML' }, { id: 'more', label: 'More' }]

const meta: Meta<typeof Tabs> = {
  title: 'Primitives/Tabs',
  component: Tabs,
  tags: ['autodocs'],
  args: { tabs, label: 'Sections', children: (id: string) => <p className="text-gray-400 text-sm">Panel {id}</p> },
}
export default meta
type Story = StoryObj<typeof Tabs>

export const Default: Story = { parameters: { expect: ['Run history', 'Panel runs'] } }
export const FromUrl: Story = { parameters: { expect: ['Panel yaml'], router: { initialEntries: ['/?tab=yaml&table=a'] } } }

/** Click and arrow keys change the selected tab; roles and tabindex follow. */
export const Keyboard: Story = {
  parameters: { expect: ['Run history'] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // State updates land after userEvent resolves, so every assertion waits for them.
    const runs = canvas.getByRole('tab', { name: 'Run history' })
    await waitFor(() => expect(runs).toHaveAttribute('aria-selected', 'true'))
    await expect(await canvas.findByText('Panel runs')).toBeVisible()
    runs.focus()
    await userEvent.keyboard('{ArrowRight}')
    const yaml = canvas.getByRole('tab', { name: 'YAML' })
    await waitFor(() => expect(yaml).toHaveAttribute('aria-selected', 'true'))
    await waitFor(() => expect(yaml).toHaveFocus())
    await expect(await canvas.findByText('Panel yaml')).toBeVisible()
    await userEvent.keyboard('{End}')
    await waitFor(() => expect(canvas.getByRole('tab', { name: 'More' })).toHaveAttribute('aria-selected', 'true'))
    await userEvent.keyboard('{ArrowRight}')
    await waitFor(() => expect(runs).toHaveAttribute('aria-selected', 'true'))
    await userEvent.click(canvas.getByRole('tab', { name: 'YAML' }))
    await expect(await canvas.findByText('Panel yaml')).toBeVisible()
  },
}
