import type { Meta, StoryObj } from '@storybook/react'
import { Spinner } from './index'

const meta: Meta<typeof Spinner> = { title: 'Primitives/Spinner', component: Spinner, tags: ['autodocs'],
  parameters: { rules: { skip: ['visible-content'], reason: 'A spinner is drawn with CSS only: no text or image (its name is in aria-label).' } } }
export default meta
type Story = StoryObj<typeof Spinner>

export const Medium: Story = {}
export const Small: Story = { args: { size: 'sm' } }
/** Hidden from assistive tech when a sibling already announces the loading state. */
export const Decorative: Story = { args: { decorative: true } }
