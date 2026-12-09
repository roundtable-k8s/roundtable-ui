import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'
import { RangePicker } from './RangePicker'
import { rangeOptions } from '../lib/history'

const meta: Meta<typeof RangePicker> = { title: 'Components/RangePicker', component: RangePicker, tags: ['autodocs'] }
export default meta
type Story = StoryObj<typeof RangePicker>

function Demo({ maxDays }: { maxDays: number }) {
  const [v, setV] = useState('24h')
  return <RangePicker options={rangeOptions({ maxRangeSeconds: maxDays * 86400 })} value={v} onChange={setV} />
}

export const WithLongestRange: Story = { render: () => <Demo maxDays={90} /> }
export const ServerMaxIsSevenDays: Story = { render: () => <Demo maxDays={7} /> }
