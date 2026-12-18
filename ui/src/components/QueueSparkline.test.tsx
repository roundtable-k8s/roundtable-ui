import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { QueueSparkline } from './QueueSparkline'
import type { QueueSample, ScaleEvent } from '../lib/queues'

const T0 = '2026-11-24T10:00:00Z'
const T10 = '2026-11-24T10:00:10Z'
const T15 = '2026-11-24T10:00:15Z'
const T20 = '2026-11-24T10:00:20Z'
const T30 = '2026-11-24T10:00:30Z'

const s = (t: string, pending: number | null, replicas: number, over: Partial<QueueSample> = {}): QueueSample =>
  ({ t, pending, ackPending: 2, redelivered: 0, waiting: 0, replicas, readyReplicas: replicas, maxReplicas: 3, ...over })

const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

// Samples at 0 s, 15 s and 30 s lay out at x = 0, 100 and 200 (W = 200).
const three = (): QueueSample[] => [s(T0, 8, 1), s(T15, 6, 2), s(T30, 4, 2)]

const ev = (over: Partial<ScaleEvent>): ScaleEvent =>
  ({ t: T10, direction: 'down', from: 2, to: 1, reason: '', source: 'sample', ...over })

/** jsdom reports a zero-size box; give the chart a real one for pointer tests. */
function mockBox(left: number, width: number) {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    left, width, top: 0, height: 54, right: left + width, bottom: 54, x: left, y: 0, toJSON: () => ({}),
  } as DOMRect)
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('QueueSparkline', () => {
  it('waits for at least two samples', () => {
    render(<QueueSparkline knight="a" samples={[s(T0, 1, 1)]} events={[]} />)
    expect(screen.getByText('Collecting samples…')).toBeInTheDocument()
  })

  it('draws the chart from exactly two samples', () => {
    render(<QueueSparkline knight="a" samples={[s(T0, 1, 1), s(T30, 2, 1)]} events={[]} />)
    expect(screen.queryByText('Collecting samples…')).toBeNull()
    expect(screen.getByRole('img')).toBeInTheDocument()
  })

  it('describes itself and shows the nearest sample on hover', () => {
    const samples = [s(T0, 8, 1), s('2026-11-24T10:00:15Z', null, 2), s(T30, 4, 2)]
    render(<QueueSparkline knight="galahad" samples={samples}
      events={[ev({ t: T10, direction: 'down', from: 2, to: 1, reason: '', source: 'sample' })]} />)
    const svg = screen.getByRole('img')
    expect(svg.getAttribute('aria-label')).toContain('now 4 pending, 2 replicas, 1 scale events')
    expect(screen.getByTestId('scale-event').textContent).toContain('▼ 2 → 1 replicas (sample)')
    // jsdom has a zero-size rect, so the pointer maps to x=0: the first sample
    fireEvent.mouseMove(svg, { clientX: 0 })
    expect(screen.getByText('8 pending · 2 in flight')).toBeInTheDocument()
    expect(screen.getByText('1/1 ready · max 3')).toBeInTheDocument()
    fireEvent.mouseLeave(svg)
    expect(screen.queryByText('8 pending · 2 in flight')).toBeNull()
  })

  it('gives the chart a test id per knight', () => {
    render(<QueueSparkline knight="galahad" samples={three()} events={[]} />)
    expect(screen.getByTestId('sparkline-galahad')).toBeInTheDocument()
  })

  it('states the time range with clock times (hours and minutes only) and the current values', () => {
    render(<QueueSparkline knight="galahad" samples={three()} events={[ev({ t: T10 })]} />)
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      `galahad: pending tasks and replicas over the last ${clock(T0)}–${clock(T30)}; now 4 pending, 2 replicas, 1 scale events`,
    )
  })

  it('says "unknown" when the latest pending count could not be read', () => {
    const samples = [s(T0, 8, 1), s(T30, null, 2)]
    render(<QueueSparkline knight="a" samples={samples} events={[]} />)
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('now unknown pending, 2 replicas, 0 scale events')
  })

  it('lays out two stacked charts with a gap, one shared time axis', () => {
    const { container } = render(<QueueSparkline knight="a" samples={three()} events={[]} />)
    const svg = screen.getByRole('img')
    expect(svg.getAttribute('width')).toBe('200')
    expect(svg.getAttribute('height')).toBe('54')
    expect(svg.getAttribute('viewBox')).toBe('0 0 200 54')
    const baselines = container.querySelectorAll('svg > line')
    expect(baselines[0].getAttribute('y1')).toBe('24')
    expect(baselines[0].getAttribute('y2')).toBe('24')
    expect(baselines[1].getAttribute('y1')).toBe('54')
    expect(baselines[1].getAttribute('y2')).toBe('54')
    expect(svg.querySelector('g[transform]')?.getAttribute('transform')).toBe('translate(0 30)')
  })

  it('makes the labels column as tall as the two charts', () => {
    render(<QueueSparkline knight="a" samples={three()} events={[]} />)
    expect(screen.getByText('pending').parentElement!.style.height).toBe('54px')
  })

  it('draws pending as a line that breaks at a null sample and replicas as steps', () => {
    const { container } = render(<QueueSparkline knight="a" samples={[s(T0, 8, 1), s(T15, null, 2), s(T30, 4, 2)]} events={[]} />)
    const paths = container.querySelectorAll('svg path')
    // pending: max 8 is the top; the null sample breaks the line
    expect(paths[0].getAttribute('d')).toBe('M0.0,0.0M200.0,12.0')
    // replicas: max 3; steps are horizontal then vertical
    expect(paths[1].getAttribute('d')).toBe('M0.0,16.0H100.0V8.0H200.0V8.0')
  })

  it('marks each scale event on both charts with its direction and a hit target', () => {
    const { container } = render(<QueueSparkline knight="a" samples={three()} events={[
      ev({ t: T10, direction: 'up', from: undefined, to: 3, reason: '', source: 'hpa' }),
      ev({ t: T20, direction: 'down', from: 2, to: 1, reason: 'idle', source: 'keda' }),
    ]} />)
    const [up, down] = screen.getAllByTestId('scale-event')

    expect(up.querySelector('text')!.textContent).toBe('▲')
    expect(down.querySelector('text')!.textContent).toBe('▼')
    // text sits on the replicas chart: H + GAP + H / 2 + 3
    expect(up.querySelector('text')!.getAttribute('y')).toBe('45')

    const rule = up.querySelector('line')!
    const hit = up.querySelector('rect')!
    expect(Number(rule.getAttribute('x1'))).toBeCloseTo(200 / 3, 5)
    expect(Number(hit.getAttribute('x'))).toBeCloseTo(200 / 3 - 5, 5)
    expect(hit.getAttribute('width')).toBe('10')
    expect(hit.getAttribute('height')).toBe('54')
    expect(hit.getAttribute('fill')).toBe('transparent')
    expect(rule.getAttribute('y2')).toBe('54')
  })

  it('titles a scale event with its direction, change, source and reason', () => {
    render(<QueueSparkline knight="a" samples={three()} events={[
      ev({ t: T10, direction: 'up', from: undefined, to: 3, reason: '', source: 'hpa' }),
      ev({ t: T20, direction: 'down', from: 2, to: 1, reason: 'idle', source: 'keda' }),
    ]} />)
    const [up, down] = screen.getAllByTestId('scale-event')
    expect(up.querySelector('title')!.textContent).toBe('▲ 3 replicas (hpa)')
    expect(down.querySelector('title')!.textContent).toBe('▼ 2 → 1 replicas (keda): idle')
  })

  it('drops events outside the sampled window', () => {
    render(<QueueSparkline knight="a" samples={three()} events={[ev({ t: '2026-11-24T09:00:00Z' })]} />)
    expect(screen.queryByTestId('scale-event')).toBeNull()
  })

  it('shows a hover marker and tooltip on the nearest sample, then removes them on leave', () => {
    mockBox(100, 400)
    const { container } = render(<QueueSparkline knight="a" samples={three()} events={[]} />)
    const svg = screen.getByRole('img')
    expect(container.querySelectorAll('svg > line')).toHaveLength(2)

    // clientX 360 maps to x = (360 - 100) / 400 * 200 = 130: nearest is the sample at x = 100
    fireEvent.mouseMove(svg, { clientX: 360 })
    expect(screen.getByText('6 pending · 2 in flight')).toBeInTheDocument()
    expect(screen.getByText(`${clock(T15)}`)).toBeInTheDocument()
    const marker = container.querySelectorAll('svg > line')[2]
    expect(marker.getAttribute('x1')).toBe('100')
    expect(marker.getAttribute('y2')).toBe('54')

    fireEvent.mouseLeave(svg)
    expect(screen.queryByText('6 pending · 2 in flight')).toBeNull()
    expect(container.querySelectorAll('svg > line')).toHaveLength(2)
  })

  it('maps the pointer to the sample at its position, not the far end', () => {
    mockBox(100, 400)
    render(<QueueSparkline knight="a" samples={three()} events={[]} />)
    // clientX 500 is the right edge: x = 200, the last sample
    fireEvent.mouseMove(screen.getByRole('img'), { clientX: 500 })
    expect(screen.getByText('4 pending · 2 in flight')).toBeInTheDocument()
  })

  it('picks the earlier sample when the pointer is exactly between two', () => {
    mockBox(100, 400)
    render(<QueueSparkline knight="a" samples={three()} events={[]} />)
    // clientX 200 maps to x = 50, the same distance from the samples at 0 and 100
    fireEvent.mouseMove(screen.getByRole('img'), { clientX: 200 })
    expect(screen.getByText('8 pending · 2 in flight')).toBeInTheDocument()
  })

  it('treats a zero-width chart as x = 0', () => {
    mockBox(100, 0)
    render(<QueueSparkline knight="a" samples={three()} events={[]} />)
    fireEvent.mouseMove(screen.getByRole('img'), { clientX: 400 })
    expect(screen.getByText('8 pending · 2 in flight')).toBeInTheDocument()
  })

  it('shows a dash for a missing pending or in-flight count and leaves out an unknown max', () => {
    const samples = [s(T0, null, 1, { ackPending: null, maxReplicas: undefined }), s(T15, 3, 1), s(T30, 4, 2)]
    render(<QueueSparkline knight="a" samples={samples} events={[]} />)
    fireEvent.mouseMove(screen.getByRole('img'), { clientX: 0 })
    expect(screen.getByText('— pending · — in flight')).toBeInTheDocument()
    expect(screen.getByText('1/1 ready')).toBeInTheDocument()
  })

  it('still shows a max of zero, since only a missing max is left out', () => {
    const samples = [s(T0, 1, 1, { maxReplicas: 0 }), s(T30, 2, 2)]
    render(<QueueSparkline knight="a" samples={samples} events={[]} />)
    fireEvent.mouseMove(screen.getByRole('img'), { clientX: 0 })
    expect(screen.getByText('1/1 ready · max 0')).toBeInTheDocument()
  })
})
