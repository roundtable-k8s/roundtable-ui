import { describe, it, expect, vi, afterEach } from 'vitest'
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

const pts = (rows: Array<[number, number]>) => rows.map(([t, v]) => ({ t, v }))
const mk = (key: string, rows: Array<[number, number]>) => ({ key, label: key, points: pts(rows) })
const geo = { ...base, step: 300, end: 600, start: 0 }
const rect = (svg: Element, left: number, width: number) => {
  svg.getBoundingClientRect = () => ({ left, width, right: left + width, top: 0, bottom: 0, height: 0, x: left, y: 0, toJSON: () => ({}) })
}
const dateText = (t: number) => new Date(t * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

describe('TrendChart geometry and hover', () => {
  afterEach(() => vi.restoreAllMocks())

  it('draws the path at scaled coordinates', () => {
    render(<TrendChart {...geo} series={[mk('a', [[0, 5], [300, 10], [600, 0]])]} />)
    expect(screen.getByTestId('trend-segment')).toHaveAttribute('d', 'M0.0 50.0 L200.0 2.0 L400.0 98.0')
    expect(screen.getByText('10s')).toBeInTheDocument()
  })
  it('puts all-zero values on the baseline instead of NaN', () => {
    render(<TrendChart {...geo} series={[mk('a', [[0, 0], [300, 0]])]} />)
    expect(screen.getByTestId('trend-segment')).toHaveAttribute('d', 'M0.0 98.0 L200.0 98.0')
  })
  it('ignores non-finite values when scaling', () => {
    render(<TrendChart {...geo} series={[mk('a', [[0, 5], [300, NaN], [600, 10]])]} />)
    expect(screen.getByText('10s')).toBeInTheDocument()
  })
  it('handles a zero-width time range', () => {
    render(<TrendChart {...base} start={100} end={100} step={60} series={[mk('a', [[100, 4]])]} />)
    const dot = screen.getByTestId('trend-dot')
    expect(dot).toHaveAttribute('cx', '0')
    expect(dot).toHaveAttribute('cy', '2')
  })
  it('names the figure, the viewBox and the latest values', () => {
    render(<TrendChart {...geo} series={[mk('p50', [[0, 1], [300, 3]]), mk('p90', [[0, 2], [300, 20]]), { key: 'e', label: 'none', points: [] }]} />)
    expect(screen.getByTestId('trend-Task duration')).toBeInTheDocument()
    const svg = screen.getByRole('img')
    expect(svg).toHaveAttribute('viewBox', '0 0 400 100')
    expect(svg).toHaveAttribute('aria-label', 'Task duration: p50 latest 3s, p90 latest 20s, none latest NaNs')
  })
  it('draws the baseline at the bottom edge', () => {
    render(<TrendChart {...geo} series={[mk('a', [[0, 1], [300, 3]])]} />)
    const base0 = screen.getByRole('img').querySelector('line')!
    expect(base0).toHaveAttribute('x1', '0')
    expect(base0).toHaveAttribute('x2', '400')
    expect(base0).toHaveAttribute('y1', '99')
    expect(base0).toHaveAttribute('y2', '99')
  })
  it('colours each series and wraps after five', () => {
    const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((k) => mk(k, [[0, 1], [300, 2]]))
    const { container } = render(<TrendChart {...geo} series={six} />)
    const stroke = ['stroke-roundtable-gold', 'stroke-sky-400', 'stroke-emerald-400', 'stroke-red-400', 'stroke-violet-400', 'stroke-roundtable-gold']
    const swatch = ['bg-roundtable-gold', 'bg-sky-400', 'bg-emerald-400', 'bg-red-400', 'bg-violet-400', 'bg-roundtable-gold']
    screen.getAllByTestId('trend-segment').forEach((el, i) => expect(el).toHaveClass(stroke[i]))
    container.querySelectorAll('figcaption [aria-hidden]').forEach((el, i) => expect(el).toHaveClass(swatch[i]))
  })
  it('fills dots with the series colour', () => {
    render(<TrendChart {...geo} series={[mk('a', [[0, 1]]), mk('b', [[0, 1]])]} />)
    const dots = screen.getAllByTestId('trend-dot')
    expect(dots[0]).toHaveClass('fill-roundtable-gold')
    expect(dots[0]).not.toHaveClass('stroke-roundtable-gold')
    expect(dots[1]).toHaveClass('fill-sky-400')
  })
  it('gives every segment and dot a unique key', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<TrendChart {...geo} series={[mk('a', [[0, 1], [300, 2], [600, 3]]), mk('b', [[0, 1]])]} />)
    render(<TrendChart {...geo} end={2400} series={[mk('c', [[0, 1], [900, 2], [1800, 3]]), mk('d', [[0, 1], [300, 1], [1200, 1], [1500, 1]])]} />)
    expect(err).not.toHaveBeenCalled()
  })

  it('shows no hover marker or tooltip until hovered, and hides them on leave', () => {
    render(<TrendChart {...geo} series={[mk('a', [[0, 5], [300, 10]])]} />)
    const svg = screen.getByRole('img')
    expect(svg.querySelectorAll('line')).toHaveLength(1)
    expect(screen.queryByRole('status')).toBeNull()
    fireEvent.mouseMove(svg, { clientX: 0 })
    expect(svg.querySelectorAll('line')).toHaveLength(2)
    fireEvent.mouseLeave(svg)
    expect(svg.querySelectorAll('line')).toHaveLength(1)
    expect(screen.queryByRole('status')).toBeNull()
  })
  it('maps the pointer position to the nearest point', () => {
    render(<TrendChart {...geo} series={[mk('a', [[0, 5], [300, 10], [600, 0]])]} />)
    const svg = screen.getByRole('img')
    rect(svg, 50, 200)
    fireEvent.mouseMove(svg, { clientX: 130 }) // 40% across: t=240
    expect(screen.getByRole('status')).toHaveTextContent('a: 10s')
    expect(svg.querySelectorAll('line')[1]).toHaveAttribute('x1', '200')
    expect(svg.querySelectorAll('line')[1]).toHaveAttribute('x2', '200')
    expect(svg.querySelectorAll('line')[1]).toHaveAttribute('y1', '0')
    expect(svg.querySelectorAll('line')[1]).toHaveAttribute('y2', '100')
    fireEvent.mouseMove(svg, { clientX: 230 }) // 90%: t=540
    expect(screen.getByRole('status')).toHaveTextContent('a: 0s')
    fireEvent.mouseMove(svg, { clientX: 55 }) // 2.5%: t=15
    expect(screen.getByRole('status')).toHaveTextContent('a: 5s')
  })
  it('keeps the earlier point when two are equally near', () => {
    render(<TrendChart {...geo} series={[mk('a', [[0, 5], [300, 10]])]} />)
    const svg = screen.getByRole('img')
    rect(svg, 50, 200)
    fireEvent.mouseMove(svg, { clientX: 100 }) // t=150
    expect(screen.getByRole('status')).toHaveTextContent('a: 5s')
  })
  it('treats an unmeasured chart as the start of the range', () => {
    render(<TrendChart {...geo} series={[mk('a', [[0, 5], [300, 10]])]} />)
    fireEvent.mouseMove(screen.getByRole('img'), { clientX: 100 }) // jsdom width is 0
    expect(screen.getByRole('status')).toHaveTextContent('a: 5s')
  })
  it('hovers the start of the range on an unmeasured chart even when the start is listed last', () => {
    render(<TrendChart {...geo} series={[mk('a', [[300, 10], [0, 5]])]} />)
    fireEvent.mouseMove(screen.getByRole('img'), { clientX: 100 }) // width 0: the pointer is at t=start
    expect(screen.getByRole('status')).toHaveTextContent('a: 5s')
  })
  it('hovers the start of the range when the pointer is on the chart edge and the chart is unmeasured', () => {
    render(<TrendChart {...geo} series={[mk('a', [[300, 10], [0, 5]])]} />)
    fireEvent.mouseMove(screen.getByRole('img'), { clientX: 0 }) // 0 / 0 would be NaN, not the start
    expect(screen.getByRole('status')).toHaveTextContent('a: 5s')
  })
  it('scales time by the span from start to end, not from zero', () => {
    render(<TrendChart {...geo} start={300} end={900} series={[mk('a', [[300, 5], [600, 10], [900, 0]])]} />)
    expect(screen.getByTestId('trend-segment')).toHaveAttribute('d', 'M0.0 50.0 L200.0 2.0 L400.0 98.0')
  })
  it('hovers by the span from start to end', () => {
    render(<TrendChart {...geo} start={300} end={900} series={[mk('a', [[300, 5], [600, 10], [900, 0]])]} />)
    const svg = screen.getByRole('img')
    rect(svg, 0, 400)
    fireEvent.mouseMove(svg, { clientX: 200 }) // half way: t=600
    expect(screen.getByRole('status')).toHaveTextContent('a: 10s')
  })
  it('shows the time of the hovered point and only series that have it', () => {
    render(<TrendChart {...geo} series={[mk('a', [[0, 5], [300, 10]]), mk('b', [[300, 7]])]} />)
    const svg = screen.getByRole('img')
    fireEvent.mouseMove(svg, { clientX: 0 })
    const tip = screen.getByRole('status')
    expect(tip).toHaveTextContent(dateText(0))
    expect(tip).toHaveTextContent('a: 5s')
    expect(tip).not.toHaveTextContent('b:')
    expect(tip.querySelectorAll('div')).toHaveLength(2)
    rect(svg, 0, 400)
    fireEvent.mouseMove(svg, { clientX: 300 })
    expect(screen.getByRole('status')).toHaveTextContent(dateText(300))
    expect(screen.getByRole('status')).toHaveTextContent('a: 10s')
    expect(screen.getByRole('status')).toHaveTextContent('b: 7s')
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
  it('marks only the option that matches the value as checked', () => {
    render(<RangePicker options={rangeOptions({ maxRangeSeconds: 90 * 86400 })} value="7d" onChange={() => {}} />)
    expect(screen.getByRole('radio', { name: '7 days' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: '24 hours' })).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByRole('radio', { name: '90 days' })).toHaveAttribute('aria-checked', 'false')
  })
  it('names the group Time range by default and uses a given label', () => {
    const { unmount } = render(<RangePicker options={rangeOptions()} value="24h" onChange={() => {}} />)
    expect(screen.getByRole('radiogroup', { name: 'Time range' })).toBeInTheDocument()
    unmount()
    render(<RangePicker options={rangeOptions()} value="24h" onChange={() => {}} label="Queue range" />)
    expect(screen.getByRole('radiogroup', { name: 'Queue range' })).toBeInTheDocument()
  })
})
