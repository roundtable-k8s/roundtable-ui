import type { Meta, StoryObj } from '@storybook/react'
import { KnightTrendsSection } from './KnightTrendsSection'
import { baseKnight, drawerWidth, NOW } from '../../test/fixtures/knightDrawer'
import { stubFetch } from '../../test/storyFetch'

const meta: Meta<typeof KnightTrendsSection> = {
  title: 'Components/KnightDrawer/KnightTrendsSection',
  component: KnightTrendsSection,
  tags: ['autodocs'],
  decorators: [drawerWidth],
  args: { knight: baseKnight, now: NOW },
}
export default meta
type Story = StoryObj<typeof KnightTrendsSection>

const limits = { maxRangeSeconds: 90 * 86400, minStepSeconds: 15, maxStepSeconds: 7 * 86400, maxPoints: 1000 }
const entry = (name: string) => ({ name, description: '', unit: 'seconds', available: true })
const T0 = Math.floor(NOW / 1000) - 24 * 3600
const series = (base: number, skip: (i: number) => boolean = () => false) =>
  [['0.5', 1], ['0.95', 3]].map(([q, k]) => ({
    labels: { quantile: String(q) },
    points: Array.from({ length: 96 }, (_, i) => ({ t: T0 + i * 900, v: base * Number(k) * (1 + 0.3 * Math.sin(i / 8)) })).filter((_, i) => !skip(i)),
  }))
const answer = (query: string, s: ReturnType<typeof series>) => ({ json: { query, unit: 'seconds', start: T0, end: T0 + 86400, step: 900, series: s } })

/** Both charts with data. */
export const Full: Story = {
  decorators: [stubFetch({
    '/api/history': { json: { configured: true, queries: [entry('duration'), entry('queue-wait')], limits } },
    '/api/history/duration': answer('duration', series(40)),
    '/api/history/queue-wait': answer('queue-wait', series(5)),
  })],
}

/** Only the duration query is listed, and it has a gap: queue wait is hidden. */
export const PartialWithGap: Story = {
  decorators: [stubFetch({
    '/api/history': { json: { configured: true, queries: [entry('duration')], limits } },
    '/api/history/duration': answer('duration', series(40, (i) => i > 30 && i < 50)),
  })],
}

/** Listed but no samples in the range. */
export const Empty: Story = {
  decorators: [stubFetch({
    '/api/history': { json: { configured: true, queries: [entry('duration'), entry('queue-wait')], limits } },
    '/api/history/duration': answer('duration', []),
    '/api/history/queue-wait': answer('queue-wait', []),
  })],
}

/** History not configured: the section renders nothing. */
export const NotConfigured: Story = {
  parameters: { rules: { skip: ['visible-content'], reason: 'History not configured: the section renders nothing by design.' } },
  decorators: [stubFetch({ '/api/history': { status: 503, body: '{"error":"history is not configured"}' } })],
}
