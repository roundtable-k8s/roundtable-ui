import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { RunNow } from './RunNow'

const apiGet = vi.fn()
const apiPost = vi.fn()
vi.mock('../lib/api', () => ({
  apiGet: (...a: unknown[]) => apiGet(...a),
  apiPost: (...a: unknown[]) => apiPost(...a),
}))

const renderIt = () => render(<MemoryRouter><RunNow chain="nightly scan" namespace="ns1" /></MemoryRouter>)
const click = async () => { await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Run now/ })) }) }

// The first poll wait is jittered +-10 % (#628); pin it so one interval is exactly one tick.
let random: ReturnType<typeof vi.spyOn>
beforeEach(() => { vi.useFakeTimers(); random = vi.spyOn(Math, 'random').mockReturnValue(0.5); apiGet.mockReset(); apiPost.mockReset() })
afterEach(() => { vi.useRealTimers(); random.mockRestore() })

describe('RunNow', () => {
  it('starts a run with the namespace and no input when blank', async () => {
    apiPost.mockResolvedValue({ run: 'scan-abc', namespace: 'ns1', phase: 'Running' })
    renderIt()
    await click()
    expect(apiPost).toHaveBeenCalledWith('/api/chains/nightly%20scan/run', { namespace: 'ns1' }, { headers: { 'Idempotency-Key': expect.any(String) } })
    expect(screen.getByText('scan-abc')).toHaveAttribute('href', '/chains?chain=scan-abc')
    expect(screen.getByTestId('run-phase')).toHaveTextContent('Running')
  })

  it('sends the typed input', async () => {
    apiPost.mockResolvedValue({ run: 'r1', namespace: 'ns1' })
    renderIt()
    fireEvent.change(screen.getByLabelText('Input for nightly scan'), { target: { value: 'hello' } })
    await click()
    expect(apiPost).toHaveBeenCalledWith(expect.any(String), { namespace: 'ns1', input: 'hello' }, expect.anything())
  })

  it('polls the run until it is done, then stops', async () => {
    apiPost.mockResolvedValue({ run: 'r1', namespace: 'ns2', phase: 'Running' })
    apiGet.mockResolvedValueOnce({ run: 'r1', namespace: 'ns2', phase: 'Running' })
      .mockResolvedValue({ run: 'r1', namespace: 'ns2', phase: 'Succeeded', done: true })
    renderIt()
    await click()
    expect(apiGet).not.toHaveBeenCalled()

    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(apiGet).toHaveBeenCalledWith('/api/chains/runs/ns2/r1', { signal: expect.any(AbortSignal) })
    expect(screen.getByTestId('run-phase')).toHaveTextContent('Running')

    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(screen.getByTestId('run-phase')).toHaveTextContent('Succeeded')

    const calls = apiGet.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(apiGet).toHaveBeenCalledTimes(calls)
  })

  it('shows the error when the run cannot be started', async () => {
    apiPost.mockRejectedValue(new Error('chain is not invokable'))
    renderIt()
    await click()
    expect(screen.getByRole('alert')).toHaveTextContent('chain is not invokable')
    expect(screen.queryByTestId('run-phase')).toBeNull()
    expect(screen.getByRole('button', { name: 'Run now' })).toBeEnabled()
  })

  it('reuses the key for a retry after a 5xx and uses a new one after success', async () => {
    apiPost.mockRejectedValueOnce(Object.assign(new Error('bad gateway'), { status: 502 }))
      .mockResolvedValue({ run: 'r1', namespace: 'ns1' })
    renderIt()
    await click()
    await click()
    await click()
    const keys = apiPost.mock.calls.map((c) => c[2].headers['Idempotency-Key'])
    expect(keys).toHaveLength(3)
    expect(keys[1]).toBe(keys[0])
    expect(keys[2]).not.toBe(keys[0])
  })

  it('sends no second request while one is in flight', async () => {
    apiPost.mockReturnValue(new Promise(() => {}))
    renderIt()
    const btn = screen.getByRole('button', { name: /Run now/ })
    await act(async () => { fireEvent.click(btn) })
    expect(btn).toBeDisabled()
    await act(async () => { fireEvent.click(btn) })
    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('shows no error before any attempt', () => {
    renderIt()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('polls nothing before a run is started', async () => {
    renderIt()
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(apiGet).not.toHaveBeenCalled()
  })

  it('ignores a poll response for a different run', async () => {
    apiPost.mockResolvedValue({ run: 'r1', namespace: 'ns1', phase: 'Running' })
    apiGet.mockResolvedValue({ run: 'other', namespace: 'ns1', phase: 'Succeeded', done: true })
    renderIt()
    await click()
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(screen.getByText('r1')).toHaveAttribute('href', '/chains?chain=r1')
    expect(screen.getByTestId('run-phase')).toHaveTextContent('Running')
  })

  it('clears the previous error when a new attempt starts', async () => {
    apiPost.mockRejectedValueOnce(new Error('chain is not invokable')).mockResolvedValue({ run: 'r1', namespace: 'ns1' })
    renderIt()
    await click()
    expect(screen.getByRole('alert')).toHaveTextContent('chain is not invokable')
    await click()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('does not send whitespace-only input', async () => {
    apiPost.mockResolvedValue({ run: 'r1', namespace: 'ns1' })
    renderIt()
    fireEvent.change(screen.getByLabelText('Input for nightly scan'), { target: { value: '   ' } })
    await click()
    expect(apiPost).toHaveBeenCalledWith(expect.any(String), { namespace: 'ns1' }, expect.anything())
  })

  it('uses a new key when the input changes before a retry', async () => {
    apiPost.mockRejectedValueOnce(Object.assign(new Error('bad gateway'), { status: 502 }))
      .mockResolvedValue({ run: 'r1', namespace: 'ns1' })
    renderIt()
    fireEvent.change(screen.getByLabelText('Input for nightly scan'), { target: { value: 'a' } })
    await click()
    fireEvent.change(screen.getByLabelText('Input for nightly scan'), { target: { value: 'b' } })
    await click()
    const keys = apiPost.mock.calls.map((c) => c[2].headers['Idempotency-Key'])
    expect(keys).toHaveLength(2)
    expect(keys[1]).not.toBe(keys[0])
  })

  it('uses a new key after a 4xx, which is not retried with the same key', async () => {
    apiPost.mockRejectedValueOnce(Object.assign(new Error('bad request'), { status: 400 }))
      .mockResolvedValue({ run: 'r1', namespace: 'ns1' })
    renderIt()
    await click()
    await click()
    const keys = apiPost.mock.calls.map((c) => c[2].headers['Idempotency-Key'])
    expect(keys).toHaveLength(2)
    expect(keys[1]).not.toBe(keys[0])
  })

  it('shows a fallback message when the failure is not an Error', async () => {
    apiPost.mockRejectedValue('boom')
    renderIt()
    await click()
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to start the run')
  })

  it('labels the button while a start is in flight', async () => {
    apiPost.mockReturnValue(new Promise(() => {}))
    renderIt()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Run now/ })) })
    expect(screen.getByRole('button', { name: 'Starting…' })).toBeDisabled()
  })

  it('shows the started text with a space before the run name', async () => {
    apiPost.mockResolvedValue({ run: 'scan-abc', namespace: 'ns1' })
    renderIt()
    await click()
    expect(screen.getByText('scan-abc').parentElement).toHaveTextContent(/^Started scan-abc$/)
  })
})
