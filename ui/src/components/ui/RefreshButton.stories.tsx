import type { Meta, StoryObj } from '@storybook/react'
import { RefreshButton } from './index'

const meta: Meta<typeof RefreshButton> = { title: 'Primitives/RefreshButton', component: RefreshButton, tags: ['autodocs'], args: { onClick: () => {} } }
export default meta
type Story = StoryObj<typeof RefreshButton>

export const Idle: Story = { parameters: { expect: ['Refresh'] } }
export const Loading: Story = { parameters: { expect: ['Refresh'] }, args: { loading: true } }
export const Disabled: Story = { parameters: { expect: ['Refresh'] }, args: { disabled: true } }
export const WithUpdatedAt: Story = { parameters: { expect: [/Updated/] }, args: { updatedAt: 1700000000000 } }
