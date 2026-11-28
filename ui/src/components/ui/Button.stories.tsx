import type { Meta, StoryObj } from '@storybook/react'
import { Plus, X } from 'lucide-react'
import { Button } from './index'

const meta: Meta<typeof Button> = { title: 'Primitives/Button', component: Button, tags: ['autodocs'], args: { children: 'Button' } }
export default meta
type Story = StoryObj<typeof Button>

export const Default: Story = {}
export const Gold: Story = { args: { tone: 'gold', icon: <Plus className="w-4 h-4" />, children: 'New' } }
export const Danger: Story = { args: { tone: 'red', children: 'Cancel run' } }
export const Small: Story = { args: { size: 'sm', children: 'Load more' } }
export const Disabled: Story = { args: { tone: 'gold', disabled: true } }
export const Solid: Story = { args: { tone: 'solid', children: 'Retry 3' } }
export const Ghost: Story = { args: { tone: 'ghost', children: 'Clear' } }
export const Link: Story = { args: { tone: 'link', size: 'sm', children: 'Retry' } }
export const IconOnly: Story = { args: { tone: 'ghost', size: 'icon', 'aria-label': 'Close', children: <X className="w-4 h-4" /> } }
