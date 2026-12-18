import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CancelRun } from './CancelRun'
import { apiPost } from '../../lib/api'
import { prPipelineChain } from '../../test/fixtures/chains'
import type { Chain } from '../../lib/types'

vi.mock('../../lib/api', () => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiFetch: vi.fn() }))
const mockPost = vi.mocked(apiPost)

const runCopy = (phase: string | null): Chain => ({
  ...prPipelineChain(), name: 'pr-pipeline-roundtable-9', runTemplate: 'pr-pipeline', phase: phase as string,
})

function deferred() {
  let resolve!: (v: unknown) => void
  let reject!: (e: unknown) => void
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

beforeEach(() => {
  mockPost.mockReset()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('CancelRun', () => {
  it('starts with no error and no status, and the button enabled', () => {
    render(<CancelRun chain={runCopy('Running')} />)
    expect(screen.getByRole('button', { name: 'Cancel run' })).toBeEnabled()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('does not treat a run without a phase as already requested', () => {
    render(<CancelRun chain={runCopy(null)} />)
    expect(screen.getByRole('button', { name: 'Cancel run' })).toBeEnabled()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('asks for confirmation naming the run and what happens to its tasks', async () => {
    const confirm = vi.mocked(window.confirm)
    render(<CancelRun chain={runCopy('Running')} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel run' }))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Cancel run pr-pipeline-roundtable-9?'))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Unfinished steps fail'))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('tasks already sent to knights are not recalled'))
  })

  it('shows Cancelling… and disables the button while the request is in flight', async () => {
    const d = deferred()
    mockPost.mockReturnValueOnce(d.promise as ReturnType<typeof apiPost>)
    render(<CancelRun chain={runCopy('Running')} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel run' }))
    expect(screen.getByRole('button', { name: 'Cancelling…' })).toBeDisabled()
    d.resolve({})
    expect(await screen.findByRole('status')).toHaveTextContent('Cancel requested')
    expect(screen.getByRole('button', { name: 'Cancel run' })).toBeDisabled()
  })

  it('clears the previous error when the next cancel starts', async () => {
    mockPost.mockRejectedValueOnce(new Error('first attempt failed'))
    render(<CancelRun chain={runCopy('Running')} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel run' }))
    expect((await screen.findByRole('alert')).textContent).toContain('first attempt failed')

    const d = deferred()
    mockPost.mockReturnValueOnce(d.promise as ReturnType<typeof apiPost>)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel run' }))
    expect(screen.queryByRole('alert')).toBeNull()
    d.resolve({})
    expect(await screen.findByRole('status')).toHaveTextContent('Cancel requested')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows a fixed message when the rejection is not an Error', async () => {
    mockPost.mockRejectedValueOnce('network down')
    render(<CancelRun chain={runCopy('Running')} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel run' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Failed to cancel the run')
  })

  it('re-enables the button once the run has moved to another phase after a cancel', async () => {
    mockPost.mockResolvedValueOnce({})
    const { rerender } = render(<CancelRun chain={runCopy('Running')} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel run' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Cancel requested')

    rerender(<CancelRun chain={runCopy('Failed')} />)
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByRole('button', { name: 'Cancel run' })).toBeEnabled()
  })
})
