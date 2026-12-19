import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useUsage } from './useUsage'
import { apiGet } from '../lib/api'
import { usageUrl, usageWindow, type UsageOpts } from '../lib/usage'

vi.mock('../lib/api', async (orig) => ({ ...(await orig<typeof import('../lib/api')>()), apiGet: vi.fn() }))
const mockGet = vi.mocked(apiGet)

const w = usageWindow(7, Date.parse('2026-12-18T12:00:00Z'))

beforeEach(() => {
  mockGet.mockReset()
  mockGet.mockResolvedValue({ rows: [] } as never)
})

describe('useUsage', () => {
  it('requests nothing without a window or when disabled', async () => {
    const none = renderHook(() => useUsage(null))
    const off = renderHook(() => useUsage(w, {}, false))
    expect(none.result.current.data).toBeNull()
    expect(off.result.current.data).toBeNull()
    expect(none.result.current.loading).toBe(false)
    expect(off.result.current.loading).toBe(false)
    await new Promise((r) => setTimeout(r, 0))
    expect(mockGet).not.toHaveBeenCalled()
  })

  it('requests the usage url for the window and options', async () => {
    const opts: UsageOpts = { table: 'dev', knight: 'galahad', groupBy: ['knight', 'status'] }
    renderHook(() => useUsage(w, opts))
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1))
    expect(mockGet.mock.calls[0][0]).toBe(usageUrl(w, opts))
  })

  it('works without options and sends no grouping', async () => {
    renderHook(() => useUsage(w))
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1))
    expect(mockGet.mock.calls[0][0]).toBe(usageUrl(w))
    expect(mockGet.mock.calls[0][0]).not.toContain('groupBy=')
  })

  it('requests again when the table changes', async () => {
    const { rerender } = renderHook(({ opts }: { opts: UsageOpts }) => useUsage(w, opts), { initialProps: { opts: { table: 'dev' } } })
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1))
    rerender({ opts: { table: 'prod' } })
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2))
    expect(mockGet.mock.calls[1][0]).toContain('table=prod')
  })

  it('requests again when the knight or the grouping changes', async () => {
    const { rerender } = renderHook(({ opts }: { opts: UsageOpts }) => useUsage(w, opts), { initialProps: { opts: { knight: 'galahad' } } })
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1))
    rerender({ opts: { knight: 'kay' } })
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2))
    expect(mockGet.mock.calls[1][0]).toContain('knight=kay')
    rerender({ opts: { knight: 'kay', groupBy: ['knight', 'status'] } })
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(3))
    // a different grouping must not collapse onto an earlier one with the same letters
    rerender({ opts: { knight: 'kay', groupBy: ['knightstatus'] } })
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(4))
    expect(mockGet.mock.calls[3][0]).toBe(usageUrl(w, { knight: 'kay', groupBy: ['knightstatus'] }))
  })
})
