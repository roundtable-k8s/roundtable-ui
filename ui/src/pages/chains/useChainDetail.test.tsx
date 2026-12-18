import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { useChainDetail } from './useChainDetail'
import { chainDetailUrl } from './urls'
import { apiGet } from '../../lib/api'
import { resetPolledStore } from '../../lib/polledStore'
import { prPipelineChain, slimChain } from '../../test/fixtures/chains'
import type { Chain } from '../../lib/types'

vi.mock('../../lib/api', () => ({ apiGet: vi.fn(), apiGetWithTotal: vi.fn(), apiGetText: vi.fn() }))

const detailCalls = () => vi.mocked(apiGet).mock.calls.filter(c => c[0] === chainDetailUrl('pr-pipeline')).length

/** A slim list item for the chain, at the given phase and step. */
const slim = (phase: string, currentStep: string): Chain => ({
  ...slimChain(prPipelineChain()), phase, currentStep,
})
const full = (phase: string, currentStep: string): Chain => ({ ...prPipelineChain(), phase, currentStep })

describe('useChainDetail', () => {
  beforeEach(() => {
    resetPolledStore()
    vi.mocked(apiGet).mockReset()
    vi.mocked(apiGet).mockImplementation((url: string) =>
      url === chainDetailUrl('pr-pipeline')
        ? Promise.resolve(full('Running', 'review'))
        : Promise.reject(new Error(`unexpected ${url}`)))
  })

  it('fetches the detail once when an expanded slim chain mounts, and shows it', async () => {
    const { result } = renderHook(() => useChainDetail(slim('Running', 'review'), true))
    await waitFor(() => expect(result.current.view?.steps?.length).toBeGreaterThan(0))
    expect(result.current.view?.name).toBe('pr-pipeline')
    expect(result.current.error).toBe('')
    expect(detailCalls()).toBe(1)
  })

  it('does not fetch the detail while collapsed', async () => {
    const { result } = renderHook(() => useChainDetail(slim('Running', 'review'), false))
    await act(() => new Promise(r => setTimeout(r, 20)))
    expect(detailCalls()).toBe(0)
    expect(result.current.view).toBeNull()
  })

  it('does not fetch the detail of a chain that is not slim, and returns it as is', async () => {
    const chain = full('Running', 'review')
    const { result } = renderHook(() => useChainDetail(chain, true))
    await act(() => new Promise(r => setTimeout(r, 20)))
    expect(detailCalls()).toBe(0)
    expect(result.current.view).toBe(chain)
    expect(result.current.error).toBe('')
  })

  it('refetches the detail when the slim phase/step moves on', async () => {
    const { result, rerender } = renderHook(({ c }) => useChainDetail(c, true), {
      initialProps: { c: slim('Running', 'review') },
    })
    await waitFor(() => expect(detailCalls()).toBe(1))
    rerender({ c: slim('Running', 'merge') })
    await waitFor(() => expect(detailCalls()).toBe(2))
    rerender({ c: slim('Succeeded', 'merge') })
    await waitFor(() => expect(detailCalls()).toBe(3))
    expect(result.current.view?.name).toBe('pr-pipeline')
  })

  it('does not refetch when the list hands over a new object with the same phase and step', async () => {
    const { rerender } = renderHook(({ c }) => useChainDetail(c, true), {
      initialProps: { c: slim('Running', 'review') },
    })
    await waitFor(() => expect(detailCalls()).toBe(1))
    rerender({ c: slim('Running', 'review') })
    await act(() => new Promise(r => setTimeout(r, 20)))
    expect(detailCalls()).toBe(1)
  })

  it('does not fetch the detail when a step change arrives while collapsed', async () => {
    const { rerender } = renderHook(({ c, open }) => useChainDetail(c, open), {
      initialProps: { c: slim('Running', 'review'), open: false },
    })
    rerender({ c: slim('Running', 'merge'), open: false })
    await act(() => new Promise(r => setTimeout(r, 20)))
    expect(detailCalls()).toBe(0)
  })

  it('returns no view when the detail is for a different chain', async () => {
    vi.mocked(apiGet).mockImplementation(() => Promise.resolve({ ...full('Running', 'review'), name: 'other-chain' }))
    const { result } = renderHook(() => useChainDetail(slim('Running', 'review'), true))
    await waitFor(() => expect(detailCalls()).toBe(1))
    await act(() => new Promise(r => setTimeout(r, 20)))
    expect(result.current.view).toBeNull()
  })

  it('reports the fetch error, and an empty error when there is none', async () => {
    vi.mocked(apiGet).mockRejectedValue(new Error('gateway down'))
    const failing = renderHook(() => useChainDetail(slim('Running', 'review'), true))
    await waitFor(() => expect(failing.result.current.error).toBe('gateway down'))
    expect(failing.result.current.view).toBeNull()
    failing.unmount()

    resetPolledStore()
    vi.mocked(apiGet).mockResolvedValue(full('Running', 'review'))
    const ok = renderHook(() => useChainDetail(slim('Running', 'review'), true))
    await waitFor(() => expect(ok.result.current.view).not.toBeNull())
    expect(ok.result.current.error).toBe('')
  })
})
