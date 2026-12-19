import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { StepDetail } from './StepDetail'
import { apiGet } from '../../lib/api'
import type { ChainStep } from '../../lib/types'

// Branches Chains.test.tsx leaves unasserted: the soft-fail badge, depends
// on, retries with and without a maximum, the output path, the sanitised
// result, the KV output's duration, and no KV request for unfinished steps or
// without a chain name.

vi.mock('../../lib/api', () => ({ apiGet: vi.fn() }))
const mockApiGet = vi.mocked(apiGet)

const step = (over: Partial<ChainStep> = {}): ChainStep => ({
  name: 'review', knight: 'galahad', domain: 'review', phase: 'Failed', startTime: null, completionTime: null,
  result: null, dependsOn: null, retryCount: 0, ...over,
})
const kvCalls = () => mockApiGet.mock.calls.map(c => c[0]).filter(u => typeof u === 'string' && u.endsWith('/output'))

beforeEach(() => {
  mockApiGet.mockReset()
  mockApiGet.mockResolvedValue({ output: 'full text', duration: '42s' })
})

describe('StepDetail', () => {
  it('shows soft fail, dependencies, retries against the maximum and the output path', () => {
    render(<StepDetail chainName="c" step={step({
      continueOnFailure: true, dependsOn: ['plan', 'build'], retryCount: 2, maxRetries: 3, outputPath: '/shared/out/review.md',
    })} />)
    expect(screen.getByText('soft fail')).toBeInTheDocument()
    expect(screen.getByText('Depends on:').parentElement).toHaveTextContent('Depends on: plan, build')
    expect(screen.getByText('Retries:').parentElement).toHaveTextContent('Retries:2/3')
    expect(screen.getByText('/shared/out/review.md')).toBeInTheDocument()
  })

  it('shows 0 retries of a maximum, and no retries, dependencies, output path or soft fail when unset', () => {
    const { unmount } = render(<StepDetail chainName="c" step={step({ maxRetries: 2 })} />)
    expect(screen.getByText('Retries:').parentElement).toHaveTextContent('Retries:0/2')
    unmount()
    render(<StepDetail chainName="c" step={step({ dependsOn: [] })} />)
    expect(screen.queryByText('Retries:')).toBeNull()
    expect(screen.queryByText('Depends on:')).toBeNull()
    expect(screen.queryByText(/Output path/)).toBeNull()
    expect(screen.queryByText('soft fail')).toBeNull()
  })

  it('shows retries without a maximum', () => {
    render(<StepDetail chainName="c" step={step({ retryCount: 1 })} />)
    expect(screen.getByText('Retries:').parentElement).toHaveTextContent(/^Retries:1$/)
  })

  it('shows the result with terminal escapes stripped', () => {
    render(<StepDetail chainName="c" step={step({ result: '\u001b[31mred\u001b[0m line\r\nnext' })} />)
    expect(screen.getByText('Result (truncated)').nextElementSibling!.textContent).toBe('red line\nnext')
  })

  it('shows the reason a skipped step was skipped', () => {
    render(<StepDetail chainName="c" step={step({ phase: 'Skipped', skipReason: 'ChainFailed' })} />)
    expect(screen.getByText('Skipped:').parentElement).toHaveTextContent('Skipped: the chain failed before this step ran')
  })

  it('loads the full output with its duration for a finished step', async () => {
    render(<StepDetail chainName="my chain" step={step({ phase: 'Succeeded' })} />)
    expect(await screen.findByText('full text')).toBeInTheDocument()
    expect(screen.getByText('⏱ 42s')).toBeInTheDocument()
    expect(kvCalls()).toEqual(['/api/chains/my%20chain/steps/review/output'])
  })

  it.each(['Failed', 'Running', 'Skipped'])('does not request the full output of a %s step', (phase) => {
    render(<StepDetail chainName="c" step={step({ phase })} />)
    expect(kvCalls()).toEqual([])
    expect(screen.queryByText(/Full Output/)).toBeNull()
  })

  it('loads the full output of a Completed step', async () => {
    render(<StepDetail chainName="c" step={step({ phase: 'Completed' })} />)
    expect(await screen.findByText('full text')).toBeInTheDocument()
    expect(kvCalls()).toEqual(['/api/chains/c/steps/review/output'])
  })

  it('shows neither the duration nor the output text when the full output has none', async () => {
    mockApiGet.mockResolvedValue({ output: '', duration: '' })
    const { container } = render(<StepDetail chainName="c" step={step({ phase: 'Succeeded' })} />)
    await waitFor(() => expect(kvCalls()).toHaveLength(1))
    expect(await screen.findByText(/Full Output \(NATS KV\)/)).toBeInTheDocument()
    expect(screen.queryByText(/⏱/)).toBeNull()
    expect(container.querySelector('pre')!.textContent).toBe('')
  })

  it('shows nothing and no loading text once the full output request returns nothing', async () => {
    mockApiGet.mockResolvedValue(null)
    render(<StepDetail chainName="c" step={step({ phase: 'Succeeded' })} />)
    await waitFor(() => expect(kvCalls()).toHaveLength(1))
    await waitFor(() => expect(screen.queryByText(/Loading full output/)).toBeNull())
    expect(screen.queryByText(/Full Output/)).toBeNull()
  })

  it('does not show a skipped reason for a step that did not skip', () => {
    render(<StepDetail chainName="c" step={step({ phase: 'Failed', skipReason: 'ChainFailed' })} />)
    expect(screen.queryByText('Skipped:')).toBeNull()
  })

  it('does not request the full output without a chain name', () => {
    render(<StepDetail chainName="" step={step({ phase: 'Completed' })} />)
    expect(kvCalls()).toEqual([])
  })
})
