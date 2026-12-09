import type { Meta, StoryObj } from '@storybook/react'
import { TrendChart } from './TrendChart'
import type { TrendSeries } from '../lib/history'
import { formatSecondsLadder } from '../lib/format'

const meta: Meta<typeof TrendChart> = {
  title: 'Components/TrendChart',
  component: TrendChart,
  tags: ['autodocs'],
  decorators: [(Story) => <div className="max-w-md p-4"><Story /></div>],
}
export default meta
type Story = StoryObj<typeof TrendChart>

const START = Date.parse('2026-03-01T00:00:00Z') / 1000
const STEP = 3600
const END = START + 24 * STEP
const pts = (f: (i: number) => number | null) =>
  Array.from({ length: 25 }, (_, i) => ({ i, v: f(i) })).flatMap(({ i, v }) => (v == null ? [] : [{ t: START + i * STEP, v }]))

const full: TrendSeries[] = [
  { key: '0.5', label: 'p50', points: pts((i) => 40 + 10 * Math.sin(i / 3)) },
  { key: '0.95', label: 'p95', points: pts((i) => 120 + 40 * Math.sin(i / 4)) },
]
const base = { start: START, end: END, step: STEP, format: formatSecondsLadder }

/** Every step has a point. */
export const Full: Story = { args: { ...base, title: 'Task duration', series: full } }

/** Steps 8–13 have no data: the line breaks, it does not drop to zero. */
export const WithGap: Story = {
  args: { ...base, title: 'Task duration', series: full.map((s) => ({ ...s, points: s.points.filter((p) => p.t < START + 8 * STEP || p.t > START + 13 * STEP) })) },
}

/** Only isolated points: drawn as dots. */
export const IsolatedPoints: Story = {
  args: { ...base, title: 'Queue wait', series: [{ key: '0.5', label: 'p50', points: pts((i) => (i % 6 === 0 ? 5 + i : null)) }] },
}

export const Empty: Story = { args: { ...base, title: 'Queue wait', series: [] } }
