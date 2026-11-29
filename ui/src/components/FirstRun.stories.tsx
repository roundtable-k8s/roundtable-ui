import type { Meta, StoryObj } from '@storybook/react'
import { FirstRun } from './FirstRun'

const meta: Meta<typeof FirstRun> = {
  title: 'Components/FirstRun',
  component: FirstRun,
  tags: ['autodocs'],
}
export default meta

type Story = StoryObj<typeof FirstRun>

/** The empty-fleet panel at page width. */
export const Default: Story = {
  decorators: [(Story) => <div className="max-w-3xl"><Story /></div>],
}

/** Stress: a phone-width column; the long kubectl command truncates and keeps its copy button. */
export const Narrow: Story = {
  decorators: [(Story) => <div className="w-80"><Story /></div>],
}
