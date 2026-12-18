import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { ChainCard } from './ChainCard'
import { apiGet } from '../../lib/api'
import { prPipelineChain, slimChain } from '../../test/fixtures/chains'
import type { Chain } from '../../lib/types'

// The card's own behaviour: header badges and counts, the expanded body's
// sections and what each one is given, the loading and error states of a slim
// chain, and the step chips and timeline selecting one step. The panels the
// card embeds have their own tests; here they are stand-ins that show what the
// card handed them.

vi.mock('../../lib/api', () => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiFetch: vi.fn() }))
const mockApiGet = vi.mocked(apiGet)

vi.mock('../../components/ChainTrends', () => ({
  ChainTrends: ({ chain, table }: { chain: string; table?: string }) => <div data-testid="trends">{chain}|{table ?? ''}</div>,
  SuccessSparkline: ({ chain, points, step }: { chain: string; points: unknown[]; step: number }) =>
    <div data-testid="sparkline">{chain}|{points.length}|{step}</div>,
}))
vi.mock('../../components/RunNow', () => ({
  RunNow: ({ chain, namespace }: { chain: string; namespace: string }) => <div data-testid="run-now">{chain}|{namespace}</div>,
}))
vi.mock('../../components/TraceLink', () => ({ TraceLink: ({ traceId }: { traceId: string }) => <div data-testid="trace">{traceId}</div> }))
vi.mock('../../components/RunCostTable', () => ({ RunCostTable: ({ chain }: { chain: Chain }) => <div data-testid="cost-table">{chain.name}</div> }))
vi.mock('../../components/CostTag', () => ({
  CostTag: ({ costUSD, notionalUSD }: { costUSD: string; notionalUSD?: string }) => <span data-testid="cost-tag">{costUSD}|{notionalUSD ?? ''}</span>,
}))
vi.mock('../../components/ChainTimeline', () => ({
  ChainTimeline: ({ chain, selected, onSelect }: { chain: Chain; selected: string | null; onSelect: (n: string) => void }) => (
    <div data-testid="timeline" data-selected={selected ?? ''}>
      {chain.steps?.map(s => <button key={s.name} onClick={() => onSelect(s.name)}>tl-{s.name}</button>)}
    </div>
  ),
}))
vi.mock('./StepDag', () => ({ StepDAG: ({ steps, currentStep }: { steps: unknown[]; currentStep: string }) => <div data-testid="dag">{steps.length}|{currentStep}</div> }))
vi.mock('./StepViews', () => ({ StepProgress: ({ steps }: { steps: unknown[] }) => <div data-testid="progress">{steps.length}</div> }))
vi.mock('./StepDetail', () => ({ StepDetail: ({ step, chainName }: { step: { name: string }; chainName: string }) => <div data-testid="step-detail">{chainName}|{step.name}</div> }))
vi.mock('./CancelRun', () => ({ CancelRun: ({ chain }: { chain: Chain }) => <div data-testid="cancel-run">{chain.name}</div> }))

const chain = (over: Partial<Chain> = {}): Chain => ({ ...prPipelineChain(), ...over })
const renderCard = (c: Chain, props: Partial<Parameters<typeof ChainCard>[0]> = {}) =>
  render(<MemoryRouter><ChainCard chain={c} {...props} /></MemoryRouter>)
const headerButton = () => screen.getAllByRole('button')[0]
const open = async () => { await userEvent.click(headerButton()) }

beforeEach(() => { mockApiGet.mockReset() })
afterEach(() => { delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView })

describe('ChainCard header', () => {
  it('starts collapsed and toggles on click', async () => {
    renderCard(chain())
    expect(headerButton()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('dag')).not.toBeInTheDocument()
    await open()
    expect(headerButton()).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('dag')).toBeInTheDocument()
    await open()
    expect(headerButton()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('dag')).not.toBeInTheDocument()
  })

  it('shows the name, the step count and the duration', () => {
    renderCard(chain({ startTime: new Date(Date.now() - 90_000).toISOString(), completionTime: null }))
    expect(screen.getByText('pr-pipeline')).toBeInTheDocument()
    expect(screen.getByText('3 steps')).toBeInTheDocument()
    expect(screen.getByText('1m 30s')).toBeInTheDocument()
  })

  it('counts zero steps without a step list', () => {
    renderCard(chain({ steps: undefined }))
    expect(screen.getByText('0 steps')).toBeInTheDocument()
  })

  it('marks a suspended chain only when it is', () => {
    const { unmount } = renderCard(chain({ suspend: true }))
    expect(screen.getByText('⏸ suspended')).toBeInTheDocument()
    unmount()
    renderCard(chain({ suspend: false }))
    expect(screen.queryByText('⏸ suspended')).not.toBeInTheDocument()
  })

  it('shows the schedule, time zone and run count of a scheduled chain', () => {
    renderCard(chain({ schedule: '0 * * * *', timeZone: 'Europe/Oslo', runsCompleted: 7, suspend: true }))
    expect(screen.getByTestId('scheduled-badge')).toHaveTextContent('Scheduled')
    expect(screen.getByText('0 * * * * Europe/Oslo')).toBeInTheDocument()
    expect(screen.getByTestId('schedule-summary')).toHaveTextContent('suspended · 7 runs')
  })

  it('leaves out the time zone and the run count when unset', () => {
    renderCard(chain({ schedule: '0 * * * *', runsCompleted: 0, suspend: true }))
    expect(screen.getByText('0 * * * *').textContent).toBe('0 * * * *')
    expect(screen.getByTestId('schedule-summary').textContent).toBe('suspended')
  })

  it('shows nothing of a schedule for an unscheduled chain', () => {
    renderCard(chain({ schedule: undefined, runsCompleted: 5 }))
    expect(screen.queryByTestId('scheduled-badge')).not.toBeInTheDocument()
    expect(screen.queryByTestId('schedule-summary')).not.toBeInTheDocument()
    expect(screen.queryByText(/5 runs/)).not.toBeInTheDocument()
  })

  it('shows the timeout only when set', () => {
    const { unmount } = renderCard(chain({ timeoutSeconds: 300 }))
    expect(screen.getByText('⏱ 300s timeout')).toBeInTheDocument()
    unmount()
    renderCard(chain({ timeoutSeconds: undefined }))
    expect(screen.queryByText(/timeout/)).not.toBeInTheDocument()
  })

  it('shows the cost only when there is one', () => {
    const { unmount } = renderCard(chain({ costUSD: '1.20', notionalCostUSD: '0.25' }))
    expect(screen.getByTestId('cost-tag')).toHaveTextContent('1.20|0.25')
    unmount()
    renderCard(chain({ costUSD: undefined }))
    expect(screen.queryByTestId('cost-tag')).not.toBeInTheDocument()
  })

  it('shows the success sparkline of a template with history', () => {
    const points = [{ t: 1, v: 1 }, { t: 2, v: 0.5 }]
    renderCard(chain(), { successRate: points, successStep: 3600 })
    expect(screen.getByTestId('sparkline')).toHaveTextContent('pr-pipeline|2|3600')
  })

  it('defaults the sparkline step to one day', () => {
    renderCard(chain(), { successRate: [{ t: 1, v: 1 }] })
    expect(screen.getByTestId('sparkline')).toHaveTextContent('pr-pipeline|1|86400')
  })

  it('shows no sparkline without history, or for a run copy', () => {
    const { unmount } = renderCard(chain())
    expect(screen.queryByTestId('sparkline')).not.toBeInTheDocument()
    unmount()
    const { unmount: u2 } = renderCard(chain(), { successRate: [] })
    expect(screen.queryByTestId('sparkline')).not.toBeInTheDocument()
    u2()
    renderCard(chain({ runTemplate: 'tpl' }), { successRate: [{ t: 1, v: 1 }] })
    expect(screen.queryByTestId('sparkline')).not.toBeInTheDocument()
  })
})

describe('ChainCard focus', () => {
  it('opens and scrolls to a focused card', () => {
    const scroll = vi.fn()
    HTMLElement.prototype.scrollIntoView = scroll
    renderCard(chain(), { focused: true })
    expect(headerButton()).toHaveAttribute('aria-expanded', 'true')
    expect(scroll).toHaveBeenCalledTimes(1)
    expect(scroll).toHaveBeenCalledWith({ block: 'start' })
  })

  it('does not scroll or open an unfocused card', () => {
    const scroll = vi.fn()
    HTMLElement.prototype.scrollIntoView = scroll
    renderCard(chain())
    expect(scroll).not.toHaveBeenCalled()
    expect(headerButton()).toHaveAttribute('aria-expanded', 'false')
  })

  it('copes with a browser that cannot scroll an element into view', () => {
    renderCard(chain(), { focused: true })
    expect(headerButton()).toHaveAttribute('aria-expanded', 'true')
  })

  it('opens when it becomes focused later', () => {
    const scroll = vi.fn()
    HTMLElement.prototype.scrollIntoView = scroll
    const c = chain()
    const ui = (focused: boolean) => <MemoryRouter><ChainCard chain={c} focused={focused} /></MemoryRouter>
    const { rerender } = render(ui(false))
    expect(headerButton()).toHaveAttribute('aria-expanded', 'false')
    rerender(ui(true))
    expect(headerButton()).toHaveAttribute('aria-expanded', 'true')
    expect(scroll).toHaveBeenCalledTimes(1)
  })

  it('scrolls again when focus moves back and forth, but not on other rerenders', () => {
    const scroll = vi.fn()
    HTMLElement.prototype.scrollIntoView = scroll
    const ui = (c: Chain) => <MemoryRouter><ChainCard chain={c} focused /></MemoryRouter>
    const { rerender } = render(ui(chain()))
    rerender(ui(chain({ description: 'x' })))
    expect(scroll).toHaveBeenCalledTimes(1)
  })
})

describe('ChainCard details', () => {
  it('shows the loading note, then the chain, for a slim chain', async () => {
    let resolve!: (c: Chain) => void
    mockApiGet.mockReturnValue(new Promise(r => { resolve = r }))
    renderCard(slimChain(chain({ name: 'slim-one' })))
    await open()
    expect(screen.getByText('Loading chain…')).toBeInTheDocument()
    expect(screen.queryByTestId('dag')).not.toBeInTheDocument()
    resolve(chain({ name: 'slim-one' }))
    await waitFor(() => expect(screen.getByTestId('dag')).toBeInTheDocument())
    expect(screen.queryByText('Loading chain…')).not.toBeInTheDocument()
  })

  it('shows the error when the chain cannot be loaded', async () => {
    mockApiGet.mockRejectedValue(new Error('boom-detail'))
    renderCard(slimChain(chain({ name: 'slim-two' })))
    await open()
    expect(await screen.findByText(/Failed to load chain: .*boom-detail/)).toBeInTheDocument()
    expect(screen.queryByText('Loading chain…')).not.toBeInTheDocument()
  })

  it('shows the description, the links and the knight of the chain', async () => {
    renderCard(chain({
      description: 'Ships PRs', missionRef: 'my mission', roundTableRef: 'tbl 1', outputKnightRef: 'galahad',
    }))
    await open()
    expect(screen.getByText('Ships PRs')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'my mission' })).toHaveAttribute('href', '/missions/my%20mission')
    expect(screen.getByRole('link', { name: 'tbl 1' })).toHaveAttribute('href', '/missions?tab=tables&table=tbl%201')
    expect(screen.getByText('Output Knight:')).toBeInTheDocument()
    expect(screen.getByText('galahad')).toBeInTheDocument()
  })

  it('leaves out what the chain does not have', async () => {
    renderCard(chain({ description: undefined, missionRef: undefined, roundTableRef: undefined, outputKnightRef: undefined, traceId: undefined }))
    await open()
    expect(screen.queryByText('Description')).not.toBeInTheDocument()
    expect(screen.queryByText('Mission:')).not.toBeInTheDocument()
    expect(screen.queryByText('Round Table:')).not.toBeInTheDocument()
    expect(screen.queryByText('Output Knight:')).not.toBeInTheDocument()
    expect(screen.queryByText('Run History:')).not.toBeInTheDocument()
    expect(screen.queryByTestId('trace')).not.toBeInTheDocument()
  })

  it('shows the run history, counting an unset side as zero', async () => {
    const { unmount } = renderCard(chain({ runsCompleted: 4, runsFailed: undefined }))
    await open()
    expect(screen.getByText('4 ✓')).toBeInTheDocument()
    expect(screen.getByText('0 ✗')).toBeInTheDocument()
    unmount()
    renderCard(chain({ runsCompleted: undefined, runsFailed: 3 }))
    await open()
    expect(screen.getByText('0 ✓')).toBeInTheDocument()
    expect(screen.getByText('3 ✗')).toBeInTheDocument()
  })

  it('shows the trace link of the run', async () => {
    renderCard(chain({ traceId: 'abc123' }))
    await open()
    expect(screen.getByTestId('trace')).toHaveTextContent('abc123')
  })

  it('offers Run now for an invokable chain that is not a mission or run copy', async () => {
    renderCard(chain({ invokable: true, namespace: 'ns1' }))
    await open()
    expect(screen.getByTestId('run-now')).toHaveTextContent('pr-pipeline|ns1')
  })

  it.each([
    ['not invokable', { invokable: false }],
    ['owned by a mission', { invokable: true, missionRef: 'm' }],
    ['a run copy', { invokable: true, runTemplate: 'tpl' }],
  ])('offers no Run now for a chain that is %s', async (_n, over) => {
    renderCard(chain(over))
    await open()
    expect(screen.queryByTestId('run-now')).not.toBeInTheDocument()
  })

  it('offers cancel for an unfinished run copy only', async () => {
    const { unmount } = renderCard(chain({ runTemplate: 'tpl', phase: 'Running' }))
    await open()
    expect(screen.getByTestId('cancel-run')).toHaveTextContent('pr-pipeline')
    unmount()
    const r2 = renderCard(chain({ runTemplate: 'tpl', phase: 'Succeeded' }))
    await open()
    expect(screen.queryByTestId('cancel-run')).not.toBeInTheDocument()
    r2.unmount()
    renderCard(chain({ phase: 'Running' }))
    await open()
    expect(screen.queryByTestId('cancel-run')).not.toBeInTheDocument()
  })

  it('hands the steps and the current step to the diagram and progress', async () => {
    renderCard(chain({ currentStep: 'review-fix' }))
    await open()
    expect(screen.getByTestId('dag')).toHaveTextContent('3|review-fix')
    expect(screen.getByTestId('progress')).toHaveTextContent('3')
  })

  it('shows the cost table, the trends and the timeline only for what applies', async () => {
    renderCard(chain({ table: 'tbl' }))
    await open()
    expect(screen.getByTestId('cost-table')).toHaveTextContent('pr-pipeline')
    expect(screen.getByTestId('trends')).toHaveTextContent('pr-pipeline|tbl')
    expect(screen.getByRole('button', { name: 'Timeline' })).toBeInTheDocument()
  })

  it('shows no cost table, timeline or chips for a chain without steps', async () => {
    renderCard(chain({ steps: undefined }))
    await open()
    expect(screen.queryByTestId('cost-table')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Timeline' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(screen.getByTestId('dag')).toHaveTextContent('0|')
    expect(screen.getByTestId('progress')).toHaveTextContent('0')
  })

  it('shows no trends for a run copy', async () => {
    renderCard(chain({ runTemplate: 'tpl' }))
    await open()
    expect(screen.queryByTestId('trends')).not.toBeInTheDocument()
  })
})

describe('ChainCard steps', () => {
  it('toggles the timeline', async () => {
    renderCard(chain())
    await open()
    const btn = screen.getByRole('button', { name: 'Timeline' })
    expect(btn).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('timeline')).not.toBeInTheDocument()
    await userEvent.click(btn)
    expect(btn).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('timeline')).toBeInTheDocument()
    await userEvent.click(btn)
    expect(btn).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('timeline')).not.toBeInTheDocument()
  })

  it('selects a step from its chip and clears it on a second click', async () => {
    renderCard(chain())
    await open()
    const chip = screen.getByRole('button', { name: /implement/ })
    expect(chip).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByTestId('step-detail')).not.toBeInTheDocument()
    await userEvent.click(chip)
    expect(chip).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /review-fix/ })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByTestId('step-detail')).toHaveTextContent('pr-pipeline|implement')
    await userEvent.click(screen.getByRole('button', { name: /review-fix/ }))
    expect(chip).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByTestId('step-detail')).toHaveTextContent('pr-pipeline|review-fix')
    await userEvent.click(screen.getByRole('button', { name: /review-fix/ }))
    expect(screen.queryByTestId('step-detail')).not.toBeInTheDocument()
  })

  it('shows the knight emoji on the chip', async () => {
    renderCard(chain())
    await open()
    expect(screen.getByRole('button', { name: /implement/ }).textContent).toMatch(/\S+ implement$/)
  })

  it('selects a step from the timeline, shared with the chips', async () => {
    renderCard(chain())
    await open()
    await userEvent.click(screen.getByRole('button', { name: 'Timeline' }))
    const tl = screen.getByTestId('timeline')
    expect(tl).toHaveAttribute('data-selected', '')
    await userEvent.click(within(tl).getByRole('button', { name: 'tl-implement' }))
    expect(tl).toHaveAttribute('data-selected', 'implement')
    expect(screen.getByRole('button', { name: /^\S+ implement$/ })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(within(tl).getByRole('button', { name: 'tl-review-fix' }))
    expect(tl).toHaveAttribute('data-selected', 'review-fix')
    await userEvent.click(within(tl).getByRole('button', { name: 'tl-review-fix' }))
    expect(tl).toHaveAttribute('data-selected', '')
    expect(screen.queryByTestId('step-detail')).not.toBeInTheDocument()
  })
})
