import { describe, it, expect } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { FanOutProgress, LoopRounds, NodeFanOutBar, StepProgress, fanOutDoneLabel } from './StepViews'
import type { ChainFanOut, ChainItem, ChainLoop, ChainStep } from '../../lib/types'

const fanOut = (over: Partial<ChainFanOut> = {}): ChainFanOut => ({ total: 10, succeeded: 4, running: 3, failed: 2, skipped: 1, pending: 0, ...over })
const step = (over: Partial<ChainStep> = {}): ChainStep => ({
  name: 'scan', knight: 'galahad', domain: 'review', phase: 'Running', startTime: null, completionTime: null,
  result: null, dependsOn: null, retryCount: 0, ...over,
})
const fanStep = (f: ChainFanOut, over: Partial<ChainStep> = {}) => step({ fanOut: f, ...over }) as ChainStep & { fanOut: ChainFanOut }
const renderIn = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>)

describe('fanOutDoneLabel', () => {
  it('shows done over total', () => {
    expect(fanOutDoneLabel(fanOut())).toBe('4/10 done')
  })
})

describe('NodeFanOutBar', () => {
  const bar = (f: ChainFanOut) => render(<svg><NodeFanOutBar fanOut={f} x={10} y={5} width={100} /></svg>).container
  it('draws nothing without items', () => {
    expect(bar({ total: 0 }).querySelector('g')).toBeNull()
  })
  it('draws a track and one coloured segment per non-empty phase, laid out left to right', () => {
    const rects = Array.from(bar(fanOut()).querySelectorAll('rect'))
    expect(rects.map(r => [r.getAttribute('x'), r.getAttribute('width'), r.getAttribute('fill')])).toEqual([
      ['10', '100', '#334155'],
      ['10', '40', '#22c55e'],
      ['50', '30', '#3b82f6'],
      ['80', '20', '#ef4444'],
      ['100', '10', '#6b7280'],
    ])
    expect(rects[1].getAttribute('y')).toBe('5')
  })
  it('skips phases with a zero count', () => {
    const rects = Array.from(bar(fanOut({ total: 4, succeeded: 2, running: 0, failed: 2, skipped: 0 })).querySelectorAll('rect'))
    expect(rects.map(r => [r.getAttribute('x'), r.getAttribute('width'), r.getAttribute('fill')])).toEqual([
      ['10', '100', '#334155'],
      ['10', '50', '#22c55e'],
      ['60', '50', '#ef4444'],
    ])
  })
})

describe('FanOutProgress', () => {
  const items: ChainItem[] = [
    { index: 0, phase: 'Running', taskId: 't-0', startTime: null, inFlight: { pod: 'pod-a', elapsedMs: 5000, heartbeatAgeMs: 3000 } },
    { index: 1, phase: 'Failed', error: 'boom \u001b[31mred', retries: 2, outputBytes: 2048 },
    { index: 2, phase: 'Succeeded', taskId: 't-2' },
  ]

  it('summarises counts, optional skipped/pending and the progress bar', () => {
    renderIn(<FanOutProgress step={fanStep(fanOut({ pending: 2 }), { phase: 'Succeeded' })} />)
    expect(screen.getByText('4 done · 3 running · 2 failed · 1 skipped · 2 pending of 10')).toBeInTheDocument()
    const pb = screen.getByRole('progressbar', { name: 'scan progress' })
    expect(pb).toHaveAttribute('aria-valuemin', '0')
    expect(pb).toHaveAttribute('aria-valuemax', '10')
    expect(pb).toHaveAttribute('aria-valuenow', '7')
    const segs = Array.from(pb.children) as HTMLElement[]
    expect(segs.map(s => [s.title, s.style.width])).toEqual([
      ['4 done', '40%'], ['3 running', '30%'], ['2 failed', '20%'], ['1 skipped', '10%'],
    ])
  })

  it('omits skipped and pending from the summary when zero, and zero-count bar segments', () => {
    renderIn(<FanOutProgress step={fanStep(fanOut({ total: 3, succeeded: 3, running: 0, failed: 0, skipped: 0, pending: 0 }), { phase: 'Succeeded' })} />)
    expect(screen.getByText('3 done · 0 running · 0 failed of 3')).toBeInTheDocument()
    expect(screen.getByRole('progressbar').children).toHaveLength(1)
  })

  it('draws no bar segments for an empty fan-out', () => {
    renderIn(<FanOutProgress step={fanStep({ total: 0, succeeded: 0, running: 0, failed: 0, skipped: 0, pending: 0 })} />)
    expect(screen.getByRole('progressbar').children).toHaveLength(0)
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')
  })

  it('shows max parallel only when set', () => {
    const { unmount } = renderIn(<FanOutProgress step={fanStep(fanOut(), { maxParallel: 4 })} />)
    expect(screen.getByText('max 4 parallel')).toBeInTheDocument()
    unmount()
    renderIn(<FanOutProgress step={fanStep(fanOut())} />)
    expect(screen.queryByText(/parallel/)).toBeNull()
  })

  it('starts expanded when the step is running and collapsed otherwise; the header toggles it', () => {
    const { unmount } = renderIn(<FanOutProgress step={fanStep(fanOut({ items }), { phase: 'Running' })} />)
    expect(screen.getByRole('button', { name: 'scan items' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('table', { name: 'scan items' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'scan items' }))
    expect(screen.getByRole('button', { name: 'scan items' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('table')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'scan items' }))
    expect(screen.getByRole('table', { name: 'scan items' })).toBeInTheDocument()
    unmount()
    renderIn(<FanOutProgress step={fanStep(fanOut({ items }), { phase: 'Succeeded' })} />)
    expect(screen.getByRole('button', { name: 'scan items' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('lists items with column headers, live cells, retries, output size and sanitised error', () => {
    renderIn(<FanOutProgress step={fanStep(fanOut({ items, omittedItems: 0 }))} />)
    const table = screen.getByRole('table', { name: 'scan items' })
    expect(within(table).getAllByRole('columnheader').map(h => h.textContent)).toEqual([
      '#', 'Phase', 'Pod', 'Elapsed', 'Heartbeat', 'Activity', 'Output', 'Error',
    ])
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(3)
    const running = within(rows[0]).getAllByRole('cell')
    expect(running[0]).toHaveTextContent('0')
    expect(running[2]).toHaveTextContent('pod-a')
    expect(running[3]).toHaveTextContent('5s')
    expect(running[4]).toHaveTextContent('3s ago')
    expect(within(running[5]).getByRole('link', { name: /activity/ })).toHaveAttribute('href', '/live?task=t-0')
    expect(running[6]).toHaveTextContent('—')
    expect(running[7]).toHaveTextContent(/^$/)
    expect(running[7]).not.toHaveAttribute('title')
    const failed = within(rows[1]).getAllByRole('cell')
    expect(failed[1]).toHaveTextContent('retry 2')
    expect(failed[2]).toHaveTextContent('—')
    expect(failed[3]).toHaveTextContent('—')
    expect(failed[4]).toHaveTextContent('—')
    expect(failed[5]).toHaveTextContent(/^$/)
    expect(failed[6]).toHaveTextContent('2.0 KB')
    expect(failed[7]).toHaveTextContent('boom red')
    expect(failed[7]).toHaveAttribute('title', 'boom red')
    // finished items show no heartbeat and no activity link, even with a task id
    const done = within(rows[2]).getAllByRole('cell')
    expect(done[1]).not.toHaveTextContent('retry')
    expect(done[4]).toHaveTextContent('—')
    expect(within(done[5]).queryByRole('link')).toBeNull()
  })

  it('shows a heartbeat only for a running item, not for a finished one that still carries live data', () => {
    renderIn(<FanOutProgress step={fanStep(fanOut({ items: [{ index: 0, phase: 'Succeeded', inFlight: { pod: 'pod-b', elapsedMs: 5000, heartbeatAgeMs: 3000 } }] }), { phase: 'Running' })} />)
    const cells = within(screen.getByRole('table', { name: 'scan items' })).getAllByRole('row')[1]
    const row = within(cells).getAllByRole('cell')
    expect(row[4]).toHaveTextContent(/^—$/)
    expect(screen.queryByText('3s ago')).toBeNull()
  })

  it('does not link a running item without a task id', () => {
    renderIn(<FanOutProgress step={fanStep(fanOut({ items: [{ index: 0, phase: 'Running' }] }))} />)
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('says how many finished items are not listed, singular and plural', () => {
    const { unmount } = renderIn(<FanOutProgress step={fanStep(fanOut({ items, omittedItems: 1 }))} />)
    expect(screen.getByText('(1 finished not listed)')).toBeInTheDocument()
    expect(screen.getByText('1 more finished item not listed')).toBeInTheDocument()
    unmount()
    renderIn(<FanOutProgress step={fanStep(fanOut({ items, omittedItems: 5 }))} />)
    expect(screen.getByText('(5 finished not listed)')).toBeInTheDocument()
    expect(screen.getByText('5 more finished items not listed')).toBeInTheDocument()
  })

  it('says nothing about omitted items when there are none', () => {
    renderIn(<FanOutProgress step={fanStep(fanOut({ items, omittedItems: 0 }))} />)
    expect(screen.queryByText(/not listed/)).toBeNull()
  })
})

describe('LoopRounds', () => {
  const body = (name: string, over = {}) => ({ name, phase: 'Succeeded', ...over })
  const loop = (over: Partial<ChainLoop> = {}): ChainLoop => ({
    iteration: 2, maxIterations: 3,
    rounds: [
      { iteration: 1, steps: [body('fix', { error: 'it broke', phase: 'Failed' })] },
      { iteration: 2, steps: [body('fix', { taskId: 'x1', phase: 'Running', inFlight: { pod: 'p-1', elapsedMs: 2000, heartbeatAgeMs: 1000 } })] },
    ],
    ...over,
  })

  it('shows the round label, outcome and on-exhausted policy when set', () => {
    renderIn(<LoopRounds loop={loop({ outcome: 'Converged', onExhausted: 'fail' })} />)
    expect(screen.getByText('round 2/3')).toBeInTheDocument()
    expect(screen.getByText('· Converged')).toBeInTheDocument()
    expect(screen.getByText('on exhausted: fail')).toBeInTheDocument()
  })

  it('omits the outcome and on-exhausted policy when unset', () => {
    renderIn(<LoopRounds loop={loop()} />)
    expect(screen.queryByText(/Converged|·|on exhausted/)).toBeNull()
  })

  it('shows the current round body steps with live cells and the headers hidden', () => {
    renderIn(<LoopRounds loop={loop()} />)
    const table = screen.getAllByRole('table', { name: 'Loop body steps' })[0]
    expect(within(table).getByText('fix')).toBeInTheDocument()
    expect(within(table).getByText('p-1')).toBeInTheDocument()
    expect(within(table).getByText('2s')).toBeInTheDocument()
    expect(within(table).getByText('1s ago')).toBeInTheDocument()
    expect(within(table).getByRole('link', { name: /activity/ })).toHaveAttribute('href', '/live?task=x1')
  })

  it('keeps the loop body column headers for screen readers', () => {
    renderIn(<LoopRounds loop={loop()} />)
    const table = screen.getAllByRole('table', { name: 'Loop body steps' })[0]
    const headers = within(table).getAllByRole('columnheader', { hidden: true }).map(h => h.textContent)
    expect(headers).toEqual(['Step', 'Phase', 'Pod', 'Elapsed', 'Heartbeat', 'Activity'])
  })

  it('lists past rounds newest first with a failed marker, errors and output summaries', () => {
    const l = loop({
      iteration: 3,
      rounds: [
        { iteration: 1, steps: [body('fix', { phase: 'Failed', error: 'it broke' })] },
        { iteration: 2, steps: [body('fix', { outputSummary: 'all good' })] },
        { iteration: 3, steps: [body('fix', { phase: 'Running' })] },
      ],
    })
    renderIn(<LoopRounds loop={l} />)
    expect(screen.getByText('Past rounds (2)')).toBeInTheDocument()
    const r2 = screen.getByRole('listitem', { name: 'round 2' })
    const r1 = screen.getByRole('listitem', { name: 'round 1' })
    expect(r2.compareDocumentPosition(r1) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(r1).getByText('Round 1')).toBeInTheDocument()
    expect(within(r1).getByText('failed')).toBeInTheDocument()
    expect(within(r1).getByText('it broke')).toBeInTheDocument()
    expect(within(r2).queryByText('failed')).toBeNull()
    expect(within(r2).getByText('all good')).toBeInTheDocument()
    expect(within(r2).queryByText('it broke')).toBeNull()
  })

  it('renders both error and output summary of a step, each only when present', () => {
    const l = loop({ rounds: [{ iteration: 1, steps: [body('a', { error: 'E1', outputSummary: 'O1' }), body('b', { outputSummary: 'O2' }), body('c', { error: 'E3' })] }], iteration: 1 })
    renderIn(<LoopRounds loop={l} />)
    expect(screen.getByText('E1')).toBeInTheDocument()
    expect(screen.getByText('O1')).toBeInTheDocument()
    expect(screen.getByText('O2')).toBeInTheDocument()
    expect(screen.getByText('E3')).toBeInTheDocument()
    expect(screen.getAllByText(/^(E|O)\d$/)).toHaveLength(4)
  })

  it('renders an error and an output summary as their own preformatted blocks, each only when set', () => {
    const l = loop({ iteration: 1, rounds: [{ iteration: 1, steps: [body('a', { error: 'E1' }), body('b', { outputSummary: 'O2' }), body('c')] }] })
    const { container } = renderIn(<LoopRounds loop={l} />)
    expect(Array.from(container.querySelectorAll('pre')).map(p => [p.textContent, p.className])).toEqual([
      ['E1', 'whitespace-pre-wrap text-red-400'],
      ['O2', 'whitespace-pre-wrap text-gray-400'],
    ])
  })

  it('shows no details row for a step without error or output, and no past rounds when there are none', () => {
    renderIn(<LoopRounds loop={loop({ rounds: [{ iteration: 2, steps: [body('fix')] }] })} />)
    expect(screen.queryByText(/Past rounds/)).toBeNull()
    expect(screen.getAllByRole('row')).toHaveLength(2) // header row + the step
  })

  it('shows no body table when the current round has no steps or is missing', () => {
    const { unmount } = renderIn(<LoopRounds loop={loop({ rounds: [{ iteration: 2, steps: [] }] })} />)
    expect(screen.queryByRole('table')).toBeNull()
    unmount()
    renderIn(<LoopRounds loop={loop({ rounds: [{ iteration: 1, steps: [body('fix')] }] })} />)
    expect(screen.getAllByRole('table')).toHaveLength(1)
    expect(screen.getByText('Past rounds (1)')).toBeInTheDocument()
  })

  it('keeps body steps with the same name apart by task id', () => {
    const l = loop({ rounds: [{ iteration: 2, steps: [body('fix', { taskId: 'a' }), body('fix', { taskId: 'b' }), body('fix')] }] })
    renderIn(<LoopRounds loop={l} />)
    expect(screen.getAllByText('fix')).toHaveLength(3)
  })
})

describe('StepProgress', () => {
  it('renders nothing when no step has fan-out, loop or a skip', () => {
    const { container } = renderIn(<StepProgress steps={[step(), step({ name: 'b', phase: 'Succeeded' })]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders a section per fan-out, loop or skipped step only, with knight, name and phase', () => {
    renderIn(<StepProgress steps={[
      step({ name: 'plain' }),
      step({ name: 'fan', fanOut: fanOut() }),
      step({ name: 'lp', loop: { iteration: 1, maxIterations: 2, rounds: [] } }),
      step({ name: 'sk', phase: 'Skipped', skipReason: 'ChainFailed' }),
    ]} />)
    expect(screen.queryByRole('region', { name: 'step plain' })).toBeNull()
    const fan = screen.getByRole('region', { name: 'step fan' })
    expect(within(fan).getByText(/fan$/)).toBeInTheDocument()
    expect(within(fan).getByText('Running')).toBeInTheDocument()
    expect(within(fan).queryByText(/^Skipped:/)).toBeNull()
    expect(within(fan).queryByText(/^round/)).toBeNull()
    const lp = screen.getByRole('region', { name: 'step lp' })
    expect(within(lp).getByText('round 1/2')).toBeInTheDocument()
    expect(within(lp).queryByRole('progressbar')).toBeNull()
    const sk = screen.getByRole('region', { name: 'step sk' })
    expect(within(sk).getByText(/^Skipped:/)).toHaveTextContent('Skipped: the chain failed before this step ran')
    expect(within(sk).queryByRole('progressbar')).toBeNull()
  })

  it('does not show a skip reason for a step that has a fan-out but did not skip', () => {
    renderIn(<StepProgress steps={[step({ name: 'fan', fanOut: fanOut(), phase: 'Succeeded' })]} />)
    expect(screen.queryByText(/Skipped/)).toBeNull()
  })
})
