import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { useState } from 'react'
import { TrendChart } from './TrendChart'
import { RangePicker } from './RangePicker'
import { rangeOptions } from '../lib/history'

const base = { title: 'Task duration', start: 0, end: 600, step: 60, format: (v: number) => `${v}s` }
const line = (ts: number[]) => ({ key: '0.5', label: 'p50', points: ts.map((t) => ({ t, v: 10 })) })

describe('TrendChart', () => {
  it('shows the empty text with no data', () => {
    render(<TrendChart {...base} series={[]} />)
    expect(screen.getByText('No data in this range')).toBeInTheDocument()
    expect(screen.queryByRole('img')).toBeNull()
  })
  it('draws one path for a full series', () => {
    render(<TrendChart {...base} series={[line([0, 60, 120, 180])]} />)
    expect(screen.getAllByTestId('trend-segment')).toHaveLength(1)
  })
  it('breaks the line at a gap and draws a lone point as a dot', () => {
    render(<TrendChart {...base} series={[line([0, 60, 120, 480])]} />)
    expect(screen.getAllByTestId('trend-segment')).toHaveLength(1)
    expect(screen.getAllByTestId('trend-dot')).toHaveLength(1)
  })
  it('shows the nearest point on hover', () => {
    render(<TrendChart {...base} series={[line([0, 60])]} />)
    fireEvent.mouseMove(screen.getByRole('img'), { clientX: 0 })
    expect(screen.getByRole('status')).toHaveTextContent('p50: 10s')
  })
})

describe('RangePicker', () => {
  it('selects a range', () => {
    const Demo = () => {
      const [v, setV] = useState('24h')
      return <RangePicker options={rangeOptions({ maxRangeSeconds: 90 * 86400 })} value={v} onChange={setV} />
    }
    render(<Demo />)
    expect(screen.getByRole('radio', { name: '24 hours' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('radio', { name: '90 days' }))
    expect(screen.getByRole('radio', { name: '90 days' })).toHaveAttribute('aria-checked', 'true')
  })
})
