import type { Meta, StoryObj } from '@storybook/react'
import { Activity } from 'lucide-react'
import { StatCard } from './index'

const meta: Meta<typeof StatCard> = { title: 'Primitives/StatCard', component: StatCard, tags: ['autodocs'], args: { label: 'Online', value: 8 } }
export default meta
type Story = StoryObj<typeof StatCard>

export const Basic: Story = { parameters: { expect: ['Online', '8'] } }
export const WithTotal: Story = { parameters: { expect: ['8/12'] }, args: { total: 12 } }
export const WithColorAndIcon: Story = { parameters: { expect: ['Online'] }, args: { color: 'text-green-400', icon: <Activity className="w-4 h-4" /> } }
export const WithDetail: Story = { parameters: { expect: ['2 starting'] }, args: { detail: '2 starting' } }
export const Everything: Story = { parameters: { expect: ['8/12', '2 starting'] }, args: { total: 12, color: 'text-green-400', icon: <Activity className="w-4 h-4" />, detail: '2 starting' } }
