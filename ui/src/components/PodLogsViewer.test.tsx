import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import { PodLogsViewer, ALL_PODS } from './PodLogsViewer'
import type { KnightPodsResponse } from '../lib/podLogs'
import { podColor } from '../lib/podLogs'
import { resetPolledStore } from '../lib/polledStore'

const apiGet = vi.fn()
const apiGetText = vi.fn()
vi.mock('../lib/api', () => ({
  apiGet: (...a: unknown[]) => apiGet(...a),
  apiGetText: (...a: unknown[]) => apiGetText(...a),
}))

const pod = (name: string, extra: Partial<KnightPodsResponse['pods'][number]> = {}) => ({
  name,
  phase: 'Running',
  ready: true,
  restarts: 0,
  containers: [
    { name: 'knight', ready: true, restartCount: 0, hasPrevious: false },
    { name: 'nats-sidecar', ready: true, restartCount: 0, hasPrevious: false },
  ],
  ...extra,
})

const podsResp: KnightPodsResponse = {
  pods: [pod('galahad-abc-2'), pod('galahad-abc-1'), pod('galahad-abc-3', { restarts: 3 })],
  default: 'galahad-abc-2',
}

const logsFor = (url: string) => {
  const p = new URL(url, 'http://x').searchParams.get('pod')
  const ts = url.includes('timestamps=true')
  const n = p?.slice(-1)
  return ts ? `2026-11-24T10:00:0${n}Z line from ${p}\n` : `line from ${p}\n`
}

beforeEach(() => {
  resetPolledStore()
  apiGet.mockReset().mockResolvedValue(podsResp)
  apiGetText.mockReset().mockImplementation(async (url: string) => logsFor(url))
})

const lastUrl = () => apiGetText.mock.calls.at(-1)![0] as string

describe('PodLogsViewer', () => {
  it('lists the pods and shows the default pod logs', async () => {
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(screen.getByTestId('pod-logs')).toHaveTextContent('line from galahad-abc-2'))
    expect(apiGet).toHaveBeenCalledWith('/api/fleet/galahad/pods', expect.anything())
    expect(lastUrl()).toBe('/api/fleet/galahad/logs?pod=galahad-abc-2')
    const select = screen.getByLabelText('Pod') as HTMLSelectElement
    expect(select.value).toBe('galahad-abc-2')
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['abc-2', 'abc-1', 'abc-3 ↻3', 'All pods (merged)'])
  })

  it('shows the logs of the selected pod every time', async () => {
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(screen.getByTestId('pod-logs')).toHaveTextContent('galahad-abc-2'))
    for (const p of ['galahad-abc-1', 'galahad-abc-3', 'galahad-abc-2']) {
      fireEvent.change(screen.getByLabelText('Pod'), { target: { value: p } })
      await waitFor(() => expect(screen.getByTestId('pod-logs')).toHaveTextContent(`line from ${p}`))
      expect(lastUrl()).toBe(`/api/fleet/galahad/logs?pod=${p}`)
    }
  })

  it('drops the answer of a pod that was switched away from mid-fetch', async () => {
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(screen.getByTestId('pod-logs')).toHaveTextContent('line from galahad-abc-2'))
    let releaseSlow!: (t: string) => void
    apiGetText.mockImplementationOnce(() => new Promise<string>((r) => { releaseSlow = r }))
    fireEvent.change(screen.getByLabelText('Pod'), { target: { value: 'galahad-abc-1' } })
    await waitFor(() => expect(releaseSlow).toBeDefined())
    fireEvent.change(screen.getByLabelText('Pod'), { target: { value: 'galahad-abc-3' } })
    await waitFor(() => expect(screen.getByTestId('pod-logs')).toHaveTextContent('line from galahad-abc-3'))
    await act(async () => { releaseSlow('line from galahad-abc-1\n') })
    expect(screen.getByTestId('pod-logs')).toHaveTextContent('line from galahad-abc-3')
    expect(screen.getByTestId('pod-logs')).not.toHaveTextContent('galahad-abc-1')
  })

  it('passes container and previous', async () => {
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(apiGetText).toHaveBeenCalled())
    fireEvent.change(screen.getByLabelText('Container'), { target: { value: 'nats-sidecar' } })
    fireEvent.click(screen.getByLabelText('Previous'))
    await waitFor(() =>
      expect(lastUrl()).toBe('/api/fleet/galahad/logs?pod=galahad-abc-2&container=nats-sidecar&previous=true'),
    )
  })

  it('merges all pods with per-pod prefixes in time order', async () => {
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(apiGetText).toHaveBeenCalled())
    fireEvent.change(screen.getByLabelText('Pod'), { target: { value: ALL_PODS } })
    await waitFor(() => expect(screen.getByTestId('pod-logs')).toHaveTextContent('[abc-1]'))
    const rows = Array.from(screen.getByTestId('pod-logs').children).map((c) => c.textContent)
    expect(rows).toEqual([
      '[abc-1] line from galahad-abc-1',
      '[abc-2] line from galahad-abc-2',
      '[abc-3] line from galahad-abc-3',
    ])
    const prefixes = Array.from(screen.getByTestId('pod-logs').querySelectorAll(':scope > span > span')).map((s) => s.className)
    expect(new Set(prefixes).size).toBe(3)
    for (const p of podsResp.pods) {
      expect(apiGetText).toHaveBeenCalledWith(`/api/fleet/galahad/logs?pod=${p.name}&timestamps=true`)
    }
  })

  it('shows per-pod errors in merged mode', async () => {
    apiGetText.mockImplementation(async (url: string) => {
      if (url.includes('abc-3')) throw new Error('No previous container logs for this pod')
      return logsFor(url)
    })
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(apiGetText).toHaveBeenCalled())
    fireEvent.change(screen.getByLabelText('Pod'), { target: { value: ALL_PODS } })
    await waitFor(() => expect(screen.getByTestId('pod-logs')).toHaveTextContent('[abc-3] Error: No previous container logs'))
    expect(screen.getByTestId('pod-logs')).toHaveTextContent('[abc-1] line from galahad-abc-1')
  })

  it('skips pods without the selected container in merged mode instead of requesting them', async () => {
    apiGet.mockResolvedValue({
      pods: [pod('galahad-abc-1'), pod('galahad-abc-2'), pod('galahad-abc-3', { containers: [{ name: 'knight', ready: true, restartCount: 0, hasPrevious: false }] })],
      default: 'galahad-abc-1',
    })
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(apiGetText).toHaveBeenCalled())
    fireEvent.change(screen.getByLabelText('Pod'), { target: { value: ALL_PODS } })
    await waitFor(() => expect(screen.getByTestId('pod-logs')).toHaveTextContent('[abc-2] line from galahad-abc-2'))
    apiGetText.mockClear()
    fireEvent.change(screen.getByLabelText('Container'), { target: { value: 'nats-sidecar' } })
    await waitFor(() => expect(apiGetText).toHaveBeenCalledTimes(2))
    expect(apiGetText).not.toHaveBeenCalledWith(expect.stringContaining('pod=galahad-abc-3'))
    expect(screen.getByTestId('pod-logs')).toHaveTextContent('[abc-3] skipped: no container "nats-sidecar"')
    expect(screen.getByTestId('pod-logs')).not.toHaveTextContent('Error')
  })

  it('names the container the shown skipped rows were fetched with, not the live selector', async () => {
    apiGet.mockResolvedValue({
      pods: [pod('galahad-abc-1'), pod('galahad-abc-3', { containers: [{ name: 'knight', ready: true, restartCount: 0, hasPrevious: false }] })],
      default: 'galahad-abc-1',
    })
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(apiGetText).toHaveBeenCalled())
    fireEvent.change(screen.getByLabelText('Pod'), { target: { value: ALL_PODS } })
    await waitFor(() => expect(screen.getByTestId('pod-logs')).toHaveTextContent('[abc-1]'))
    fireEvent.change(screen.getByLabelText('Container'), { target: { value: 'nats-sidecar' } })
    await waitFor(() => expect(screen.getByTestId('pod-logs')).toHaveTextContent('skipped: no container "nats-sidecar"'))
    // A slow fetch for the next container must not relabel the shown result.
    const releases: ((v: string) => void)[] = []
    apiGetText.mockImplementation(() => new Promise<string>((r) => { releases.push(r) }))
    fireEvent.change(screen.getByLabelText('Container'), { target: { value: 'knight' } })
    await waitFor(() => expect(apiGetText).toHaveBeenCalled())
    await act(async () => { releases.forEach((r) => r('2026-11-24T10:00:01Z late line\n')) })
    await waitFor(() => expect(screen.getByTestId('pod-logs')).toHaveTextContent('late line'))
    expect(screen.getByTestId('pod-logs')).not.toHaveTextContent('skipped: no container')
  })

  it('refresh fetches logs exactly once', async () => {
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(screen.getByTestId('pod-logs')).toHaveTextContent('galahad-abc-2'))
    apiGetText.mockClear()
    apiGet.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(apiGetText).toHaveBeenCalledTimes(1))
    // Flush the pods reload and any request it might trigger before the final counts.
    await act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve() })
    expect(apiGet).toHaveBeenCalledTimes(1)
    expect(apiGetText).toHaveBeenCalledTimes(1)
    expect(lastUrl()).toBe('/api/fleet/galahad/logs?pod=galahad-abc-2')
  })

  it('renders merged lines as valid markup (no block elements inside pre)', async () => {
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(apiGetText).toHaveBeenCalled())
    fireEvent.change(screen.getByLabelText('Pod'), { target: { value: ALL_PODS } })
    await waitFor(() => expect(screen.getByTestId('pod-logs')).toHaveTextContent('[abc-1]'))
    const pre = screen.getByTestId('pod-logs')
    expect(pre.querySelector('div')).toBeNull()
    expect(pre.querySelectorAll(':scope > span.block').length).toBe(3)
  })

  it('shows a fetch error', async () => {
    apiGetText.mockRejectedValue(new Error('Pod not found for this knight'))
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(screen.getByTestId('pod-logs')).toHaveTextContent('Error: Pod not found for this knight'))
  })

  it('shows a pod list failure as an error, not as an empty pod list', async () => {
    apiGet.mockRejectedValue(new Error('HTTP 500'))
    render(<PodLogsViewer knightName="galahad" />)
    expect(await screen.findByText('Error: HTTP 500')).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'No pods' })).toBeNull()
    expect(apiGetText).not.toHaveBeenCalled()
  })

  it('shows an empty pod list as no pods, without an error', async () => {
    apiGet.mockResolvedValue({ pods: [] })
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(apiGet).toHaveBeenCalled())
    expect(await screen.findByRole('option', { name: 'No pods' })).toBeInTheDocument()
    expect(screen.queryByText(/^Error:/)).toBeNull()
  })

  it('hides the merged option for a single pod', async () => {
    apiGet.mockResolvedValue({ pods: [pod('galahad-abc-1')], default: 'galahad-abc-1' })
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(screen.getByTestId('pod-logs')).toHaveTextContent('galahad-abc-1'))
    expect(screen.queryByRole('option', { name: 'All pods (merged)' })).toBeNull()
  })

  const oneContainer = [{ name: 'knight', ready: true, restartCount: 0, hasPrevious: false }]
  const logsText = () => screen.getByTestId('pod-logs')

  it('requests nothing before the pod list arrives and shows no spinner then', async () => {
    let release!: (v: KnightPodsResponse) => void
    apiGet.mockImplementation(() => new Promise<KnightPodsResponse>((r) => { release = r }))
    render(<PodLogsViewer knightName="galahad" />)
    expect(apiGetText).not.toHaveBeenCalled()
    expect(screen.queryByText('Loading logs...')).toBeNull()
    expect(logsText()).toHaveTextContent('No logs available')
    await act(async () => { release(podsResp) })
    await waitFor(() => expect(logsText()).toHaveTextContent('line from galahad-abc-2'))
    for (const [u] of apiGetText.mock.calls) expect(u).toBe('/api/fleet/galahad/logs?pod=galahad-abc-2')
  })

  it('shows a spinner while logs load and hides it afterwards', async () => {
    let release!: (t: string) => void
    apiGetText.mockImplementation(() => new Promise<string>((r) => { release = r }))
    render(<PodLogsViewer knightName="galahad" />)
    expect(await screen.findByText('Loading logs...')).toBeInTheDocument()
    await act(async () => { release('hello\n') })
    expect(screen.queryByText('Loading logs...')).toBeNull()
    expect(logsText()).toHaveTextContent('hello')
  })

  it('stops the spinner after a failed fetch and clears the error on the next success', async () => {
    apiGetText.mockRejectedValueOnce(new Error('boom'))
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(logsText()).toHaveTextContent('Error: boom'))
    expect(screen.queryByText('Loading logs...')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(logsText()).toHaveTextContent('line from galahad-abc-2'))
    expect(logsText()).not.toHaveTextContent('Error')
  })

  it('drops the logs shown before when the next fetch fails', async () => {
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(logsText()).toHaveTextContent('line from galahad-abc-2'))
    apiGetText.mockRejectedValue(new Error('gone'))
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(logsText()).toHaveTextContent('Error: gone'))
    // The error is cleared by the next fetch; the old logs must not come back.
    let release!: (t: string) => void
    apiGetText.mockImplementation(() => new Promise<string>((r) => { release = r }))
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await act(async () => { release('') })
    expect(logsText()).toHaveTextContent('No logs available')
    expect(logsText()).not.toHaveTextContent('line from')
  })

  it('refreshes logs on every click of Refresh', async () => {
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(logsText()).toHaveTextContent('galahad-abc-2'))
    apiGetText.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(apiGetText).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(apiGetText).toHaveBeenCalledTimes(2))
  })

  it('ignores the error of a superseded request', async () => {
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(logsText()).toHaveTextContent('line from galahad-abc-2'))
    let failSlow!: (e: Error) => void
    apiGetText.mockImplementationOnce(() => new Promise<string>((_, rej) => { failSlow = rej }))
    fireEvent.change(screen.getByLabelText('Pod'), { target: { value: 'galahad-abc-1' } })
    await waitFor(() => expect(failSlow).toBeDefined())
    fireEvent.change(screen.getByLabelText('Pod'), { target: { value: 'galahad-abc-3' } })
    await waitFor(() => expect(logsText()).toHaveTextContent('line from galahad-abc-3'))
    await act(async () => { failSlow(new Error('stale failure')) })
    expect(logsText()).toHaveTextContent('line from galahad-abc-3')
    expect(logsText()).not.toHaveTextContent('stale failure')
  })

  it('keeps the spinner while a newer request is pending after an older one fails', async () => {
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(logsText()).toHaveTextContent('line from galahad-abc-2'))
    let failSlow!: (e: Error) => void
    apiGetText.mockImplementationOnce(() => new Promise<string>((_, rej) => { failSlow = rej }))
    fireEvent.change(screen.getByLabelText('Pod'), { target: { value: 'galahad-abc-1' } })
    await waitFor(() => expect(failSlow).toBeDefined())
    apiGetText.mockImplementationOnce(() => new Promise<string>(() => {}))
    fireEvent.change(screen.getByLabelText('Pod'), { target: { value: 'galahad-abc-3' } })
    await screen.findByText('Loading logs...')
    await act(async () => { failSlow(new Error('stale failure')) })
    expect(screen.getByText('Loading logs...')).toBeInTheDocument()
  })

  it('drops the merged answer of a superseded request', async () => {
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(apiGetText).toHaveBeenCalled())
    const releases: ((v: string) => void)[] = []
    apiGetText.mockImplementation(() => new Promise<string>((r) => { releases.push(r) }))
    fireEvent.change(screen.getByLabelText('Pod'), { target: { value: ALL_PODS } })
    await waitFor(() => expect(releases.length).toBe(3))
    apiGetText.mockImplementation(async (url: string) => logsFor(url))
    fireEvent.change(screen.getByLabelText('Pod'), { target: { value: 'galahad-abc-1' } })
    await waitFor(() => expect(logsText()).toHaveTextContent('line from galahad-abc-1'))
    await act(async () => { releases.forEach((r) => r('2026-11-24T10:00:01Z stale merged\n')) })
    expect(logsText()).toHaveTextContent('line from galahad-abc-1')
    expect(logsText()).not.toHaveTextContent('stale merged')
  })

  it('labels not-ready pods with their phase, or "not ready" when there is none', async () => {
    apiGet.mockResolvedValue({
      pods: [pod('galahad-abc-1', { ready: false, phase: 'Pending' }), pod('galahad-abc-2', { ready: false, phase: '' }), pod('galahad-abc-3')],
      default: 'galahad-abc-1',
    })
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(apiGetText).toHaveBeenCalled())
    const labels = within(screen.getByLabelText('Pod') as HTMLSelectElement).getAllByRole('option').map((o) => o.textContent)
    expect(labels).toEqual(['abc-1 (pending)', 'abc-2 (not ready)', 'abc-3', 'All pods (merged)'])
  })

  it('offers the container picker only when there is more than one container', async () => {
    apiGet.mockResolvedValue({ pods: [pod('galahad-abc-1', { containers: oneContainer })], default: 'galahad-abc-1' })
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(logsText()).toHaveTextContent('galahad-abc-1'))
    expect(screen.queryByLabelText('Container')).toBeNull()
  })

  it('labels the tail length per pod only in the merged view', async () => {
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(logsText()).toHaveTextContent('galahad-abc-2'))
    expect(screen.getByText('Last 100 lines')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Pod'), { target: { value: ALL_PODS } })
    expect(await screen.findByText('Last 100 lines per pod')).toBeInTheDocument()
  })

  it('shows no containers picker options from another pod after switching pods', async () => {
    apiGet.mockResolvedValue({
      pods: [
        pod('galahad-abc-1'),
        pod('galahad-abc-2', { containers: [{ name: 'knight', ready: true, restartCount: 0, hasPrevious: false }, { name: 'other', ready: true, restartCount: 0, hasPrevious: false }] }),
      ],
      default: 'galahad-abc-1',
    })
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(apiGetText).toHaveBeenCalled())
    // A single pod offers only its own containers, not the union over all pods.
    expect(within(screen.getByLabelText('Container')).queryByRole('option', { name: 'other' })).toBeNull()
    fireEvent.change(screen.getByLabelText('Container'), { target: { value: 'nats-sidecar' } })
    await waitFor(() => expect(lastUrl()).toContain('container=nats-sidecar'))
    fireEvent.change(screen.getByLabelText('Pod'), { target: { value: 'galahad-abc-2' } })
    await waitFor(() => expect(lastUrl()).toBe('/api/fleet/galahad/logs?pod=galahad-abc-2'))
    expect((screen.getByLabelText('Container') as HTMLSelectElement).value).toBe('')
    // A container the pod does have survives a pod-list reload.
    fireEvent.change(screen.getByLabelText('Container'), { target: { value: 'other' } })
    await waitFor(() => expect(lastUrl()).toBe('/api/fleet/galahad/logs?pod=galahad-abc-2&container=other'))
    expect((screen.getByLabelText('Container') as HTMLSelectElement).value).toBe('other')
  })

  describe('pod list reloads', () => {
    const reload = async (next: KnightPodsResponse) => {
      apiGet.mockResolvedValue(next)
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
      await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2))
    }

    it('keeps the selected pod when it is still listed', async () => {
      render(<PodLogsViewer knightName="galahad" />)
      await waitFor(() => expect(logsText()).toHaveTextContent('galahad-abc-2'))
      fireEvent.change(screen.getByLabelText('Pod'), { target: { value: 'galahad-abc-3' } })
      await waitFor(() => expect(logsText()).toHaveTextContent('line from galahad-abc-3'))
      await reload({ pods: [pod('galahad-abc-1'), pod('galahad-abc-3'), pod('galahad-abc-4')], default: 'galahad-abc-1' })
      await waitFor(() => expect(screen.getByLabelText('Pod')).toHaveValue('galahad-abc-3'))
      await act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve() })
      expect(screen.getByLabelText('Pod')).toHaveValue('galahad-abc-3')
    })

    it('keeps the merged view', async () => {
      render(<PodLogsViewer knightName="galahad" />)
      await waitFor(() => expect(apiGetText).toHaveBeenCalled())
      fireEvent.change(screen.getByLabelText('Pod'), { target: { value: ALL_PODS } })
      await waitFor(() => expect(logsText()).toHaveTextContent('[abc-1]'))
      await reload({ pods: [pod('galahad-abc-1'), pod('galahad-abc-2')], default: 'galahad-abc-1' })
      await act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve() })
      expect(screen.getByLabelText('Pod')).toHaveValue(ALL_PODS)
    })

    it('falls back to the default pod when the selected one is gone', async () => {
      render(<PodLogsViewer knightName="galahad" />)
      await waitFor(() => expect(logsText()).toHaveTextContent('galahad-abc-2'))
      await reload({ pods: [pod('galahad-abc-5'), pod('galahad-abc-6')], default: 'galahad-abc-6' })
      await waitFor(() => expect(screen.getByLabelText('Pod')).toHaveValue('galahad-abc-6'))
      await waitFor(() => expect(logsText()).toHaveTextContent('line from galahad-abc-6'))
    })

    it('falls back to the first pod when there is no default', async () => {
      render(<PodLogsViewer knightName="galahad" />)
      await waitFor(() => expect(logsText()).toHaveTextContent('galahad-abc-2'))
      await reload({ pods: [pod('galahad-abc-5'), pod('galahad-abc-6')] })
      await waitFor(() => expect(screen.getByLabelText('Pod')).toHaveValue('galahad-abc-5'))
    })

    it('selects nothing when the pods are all gone', async () => {
      render(<PodLogsViewer knightName="galahad" />)
      await waitFor(() => expect(logsText()).toHaveTextContent('galahad-abc-2'))
      await reload({ pods: [] })
      await screen.findByRole('option', { name: 'No pods' })
      expect(screen.getByLabelText('Pod')).toHaveValue('')
    })
  })

  it('resets the selection and logs when the knight changes', async () => {
    apiGet.mockImplementation(async (url: string) =>
      url.includes('/percival/')
        ? { pods: [pod('percival-x-1'), pod('percival-x-2')], default: 'percival-x-2' }
        : podsResp,
    )
    const { rerender } = render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(logsText()).toHaveTextContent('line from galahad-abc-2'))
    fireEvent.change(screen.getByLabelText('Container'), { target: { value: 'nats-sidecar' } })
    fireEvent.click(screen.getByLabelText('Previous'))
    await waitFor(() => expect(lastUrl()).toContain('previous=true'))
    apiGetText.mockClear()
    apiGetText.mockImplementation(() => new Promise<string>(() => {}))
    let release!: (v: KnightPodsResponse) => void
    apiGet.mockImplementation(() => new Promise<KnightPodsResponse>((r) => { release = r }))
    rerender(<PodLogsViewer knightName="percival" />)
    await waitFor(() => expect(release).toBeDefined())
    // The old knight's flags are gone before the new pods arrive.
    expect(screen.getByLabelText('Previous')).not.toBeChecked()
    apiGetText.mockImplementation(async (url: string) => logsFor(url))
    await act(async () => { release({ pods: [pod('percival-x-1'), pod('percival-x-2')], default: 'percival-x-2' }) })
    await waitFor(() => expect(logsText()).toHaveTextContent('line from percival-x-2'))
    expect(lastUrl()).toBe('/api/fleet/percival/logs?pod=percival-x-2')
    expect(screen.getByLabelText('Previous')).not.toBeChecked()
    expect(screen.getByLabelText('Container')).toHaveValue('')
  })

  describe('merged view details', () => {
    const merged = async () => {
      render(<PodLogsViewer knightName="galahad" />)
      await waitFor(() => expect(apiGetText).toHaveBeenCalled())
      fireEvent.change(screen.getByLabelText('Pod'), { target: { value: ALL_PODS } })
    }

    it('says no logs when every pod answers empty', async () => {
      apiGetText.mockResolvedValue('')
      await merged()
      await waitFor(() => expect(logsText()).toHaveTextContent('No logs available'))
    })

    it('does not say no logs when there are lines', async () => {
      await merged()
      await waitFor(() => expect(logsText()).toHaveTextContent('[abc-1]'))
      expect(logsText()).not.toHaveTextContent('No logs available')
    })

    it('shows only the errors, not "No logs available", when every pod fails', async () => {
      apiGetText.mockImplementation(async (url: string) => {
        if (url.includes('timestamps')) throw new Error('denied')
        return logsFor(url)
      })
      await merged()
      await waitFor(() => expect(logsText()).toHaveTextContent('[abc-3] Error: denied'))
      expect(logsText()).not.toHaveTextContent('No logs available')
    })

    it('shows an error and lines together', async () => {
      apiGetText.mockImplementation(async (url: string) => {
        if (url.includes('abc-3')) throw new Error('denied')
        return logsFor(url)
      })
      await merged()
      await waitFor(() => expect(logsText()).toHaveTextContent('[abc-3] Error: denied'))
      expect(logsText()).toHaveTextContent('[abc-1] line from galahad-abc-1')
      expect(logsText()).not.toHaveTextContent('No logs available')
    })

    it('colours error rows by the pod position, and falls back to the first colour', async () => {
      apiGetText.mockImplementation(async (url: string) => {
        if (url.includes('abc-3')) throw new Error('denied')
        return logsFor(url)
      })
      await merged()
      await waitFor(() => expect(logsText()).toHaveTextContent('Error: denied'))
      const row = Array.from(logsText().children).find((c) => c.textContent?.includes('Error: denied'))!
      // abc-3 is the third pod in the list.
      expect(row.firstElementChild).toHaveClass(podColor(2))
      expect(row.firstElementChild).not.toHaveClass(podColor(0))
    })

    it('colours skipped rows by the pod position', async () => {
      apiGet.mockResolvedValue({
        pods: [pod('galahad-abc-1'), pod('galahad-abc-2'), pod('galahad-abc-3', { containers: oneContainer })],
        default: 'galahad-abc-1',
      })
      await merged()
      await waitFor(() => expect(logsText()).toHaveTextContent('[abc-2]'))
      fireEvent.change(screen.getByLabelText('Container'), { target: { value: 'nats-sidecar' } })
      await waitFor(() => expect(logsText()).toHaveTextContent('skipped'))
      const row = Array.from(logsText().children).find((c) => c.textContent?.includes('skipped'))!
      expect(row.firstElementChild).toHaveClass(podColor(2))
    })

    it('shows the fallback message for a non-Error rejection', async () => {
      apiGetText.mockImplementation(async (url: string) => {
        if (url.includes('abc-3')) throw 'plain string'
        return logsFor(url)
      })
      await merged()
      await waitFor(() => expect(logsText()).toHaveTextContent('[abc-3] Error: Unknown error'))
    })

    it('stays empty when the pod list is emptied while merged', async () => {
      await merged()
      await waitFor(() => expect(logsText()).toHaveTextContent('[abc-1]'))
      apiGetText.mockClear()
      apiGet.mockResolvedValue({ pods: [] })
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
      await waitFor(() => expect(logsText()).toHaveTextContent('No logs available'))
      await act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve() })
      for (const [u] of apiGetText.mock.calls) expect(u).not.toContain('pod=undefined')
      expect(logsText()).toHaveTextContent('No logs available')
    })
  })

  it('shows the fallback message for a non-Error rejection of a single pod', async () => {
    apiGetText.mockRejectedValue('plain string')
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(logsText()).toHaveTextContent('Error: Unknown error'))
  })

  it('says no logs for an empty single-pod answer', async () => {
    apiGetText.mockResolvedValue('')
    render(<PodLogsViewer knightName="galahad" />)
    await waitFor(() => expect(apiGetText).toHaveBeenCalled())
    await waitFor(() => expect(logsText()).toHaveTextContent('No logs available'))
  })
})
