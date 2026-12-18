import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, fireEvent } from '@testing-library/react'
import { useState } from 'react'
import { SnapshotButton, snapshotErrorMessage } from './SnapshotButton'
import type { Knight } from '../hooks/useFleet'

const k = (over: Partial<Knight> = {}): Knight => ({
  name: 'galahad', domain: 'dev', status: 'online', ready: true, restarts: 0, age: '1h', image: 'img', labels: {}, ...over,
})
const res = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const fetchMock = vi.fn()
let detail: Knight

function Host({ name = 'galahad', start }: { name?: string; start?: Knight }) {
  const [knight, setKnight] = useState(start ?? k({ name }))
  return <><SnapshotButton name={name} namespace="roundtable" knight={knight} onDetail={setKnight} />
    <ul>{(knight.workspaceSnapshots ?? []).map((s) => <li key={s.name}>{s.name}</li>)}</ul></>
}

beforeEach(() => {
  vi.useFakeTimers()
  detail = k()
  fetchMock.mockReset()
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return Promise.resolve(res(202, { expectedName: 'snap-1', note: 'Knight is suspended; it snapshots on resume.' }))
    return Promise.resolve(res(200, detail))
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => { vi.useRealTimers() })

const click = async () => { await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Take snapshot/ })) }) }
const posts = () => fetchMock.mock.calls.filter((c) => c[1]?.method === 'POST')

describe('SnapshotButton', () => {
  it('posts once with the namespace, shows note and expected name, then polling stops once it is ready', async () => {
    render(<Host />)
    await click()
    expect(posts()).toHaveLength(1)
    expect(posts()[0][0]).toBe('/api/knights/galahad/snapshot?namespace=roundtable')
    expect(screen.getByText(/snapshots on resume/)).toBeInTheDocument()
    expect(screen.getByText('snap-1')).toBeInTheDocument()

    const snap = (readyToUse: boolean) => k({ workspaceSnapshots: [{ name: 'snap-1', createdAt: '2026-01-01T00:00:00Z', readyToUse }] })
    detail = snap(false)
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    expect(screen.getByRole('listitem')).toHaveTextContent('snap-1')
    expect(screen.queryByText(/Expected:/)).not.toBeInTheDocument()
    // still Pending: polling continues and picks up Ready without a refresh
    const gets = fetchMock.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    expect(fetchMock.mock.calls.length).toBeGreaterThan(gets)
    detail = snap(true)
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    expect(screen.getByRole('listitem')).toHaveTextContent('snap-1')
    const after = fetchMock.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(fetchMock.mock.calls.length).toBe(after)
  })

  it('shows Pending then Ready', async () => {
    function Rows() {
      const [knight, setKnight] = useState(k())
      return <><SnapshotButton name="galahad" knight={knight} onDetail={setKnight} />
        <ul>{(knight.workspaceSnapshots ?? []).map((x) => <li key={x.name}>{x.name}:{x.readyToUse ? 'Ready' : 'Pending'}</li>)}</ul></>
    }
    render(<Rows />)
    await click()
    detail = k({ workspaceSnapshots: [{ name: 'snap-1', readyToUse: false }] })
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    expect(screen.getByRole('listitem')).toHaveTextContent('snap-1:Pending')
    detail = k({ workspaceSnapshots: [{ name: 'snap-1', readyToUse: true }] })
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    expect(screen.getByRole('listitem')).toHaveTextContent('snap-1:Ready')
  })

  it('stops polling when the condition reports a failure', async () => {
    render(<Host />)
    await click()
    detail = k({ workspaceSnapshotsCondition: { status: 'False', reason: 'Failed' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    const gets = fetchMock.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(fetchMock.mock.calls.length).toBe(gets)
  })

  it('posts once on a double click in the same tick', async () => {
    render(<Host />)
    const b = screen.getByRole('button', { name: /Take snapshot/ })
    await act(async () => { fireEvent.click(b); fireEvent.click(b) })
    expect(posts()).toHaveLength(1)
  })

  it('stops polling after 60 s', async () => {
    render(<Host />)
    await click()
    await act(async () => { await vi.advanceTimersByTimeAsync(61_000) })
    const gets = fetchMock.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(fetchMock.mock.calls.length).toBe(gets)
  })

  it.each([
    [409, /moment ago/],
    [422, /pvc workspace/],
    [404, /not enabled/],
  ])('maps %i to a plain sentence', async (status, re) => {
    fetchMock.mockImplementation(() => Promise.resolve(res(status, { error: 'raw' })))
    render(<Host />)
    await click()
    expect(screen.getByRole('alert')).toHaveTextContent(re)
  })

  it('disables itself while pending', async () => {
    let resolve!: (r: Response) => void
    fetchMock.mockImplementation(() => new Promise<Response>((r) => { resolve = r }))
    render(<Host />)
    await click()
    expect(screen.getByRole('button', { name: /Requesting/ })).toBeDisabled()
    await act(async () => { resolve(res(202, {})) })
    expect(screen.getByRole('button', { name: /Take snapshot/ })).toBeEnabled()
  })

  it('starts with no message, error or expected name', () => {
    render(<Host />)
    expect(screen.getByTestId('snapshot-button').textContent).toBe('Take snapshot')
  })

  it('posts to the bare path when no namespace is given', async () => {
    render(<SnapshotButton name="galahad" knight={k()} onDetail={() => {}} />)
    await click()
    expect(posts()[0][0]).toBe('/api/knights/galahad/snapshot')
  })

  it('polls the knight detail under its own url', async () => {
    render(<Host />)
    await click()
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    expect(fetchMock.mock.calls.map((c) => c[0])).toContain('/api/fleet/galahad')
  })

  it('keeps polling while the condition is not a failure', async () => {
    render(<Host />)
    await click()
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    const gets = fetchMock.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    expect(fetchMock.mock.calls.length).toBeGreaterThan(gets)
    detail = k({ workspaceSnapshotsCondition: { status: 'True', reason: 'Ready' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    const later = fetchMock.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    expect(fetchMock.mock.calls.length).toBeGreaterThan(later)
  })

  it('stops polling when the failure reason changes while the status stays False', async () => {
    detail = k({ workspaceSnapshotsCondition: { status: 'False', reason: 'New' } })
    render(<Host start={k({ workspaceSnapshotsCondition: { status: 'False', reason: 'Old' } })} />)
    await click()
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    const gets = fetchMock.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(fetchMock.mock.calls.length).toBe(gets)
  })

  it('does not pass an empty detail up to the parent', async () => {
    detail = null as unknown as Knight
    render(<Host />)
    await click()
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    expect(screen.getByTestId('snapshot-button')).toBeInTheDocument()
    expect(screen.getByTestId('snapshot-button')).toHaveTextContent(/snapshots on resume/)
  })

  it('keeps working when the condition is dropped from the detail', async () => {
    render(<Host start={k({ workspaceSnapshotsCondition: { status: 'True' } })} />)
    await click()
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    expect(screen.getByTestId('snapshot-button')).toBeInTheDocument()
  })

  it('treats only snapshots that appear after the click as new', async () => {
    detail = k({ workspaceSnapshots: [{ name: 'old-1', readyToUse: true }] })
    fetchMock.mockImplementation((_url: string, init?: RequestInit) =>
      init?.method === 'POST' ? Promise.resolve(res(202, { note: 'queued' })) : Promise.resolve(res(200, detail)))
    render(<Host start={k({ workspaceSnapshots: [{ name: 'old-1', readyToUse: true }] })} />)
    await click()
    expect(screen.getByTestId('snapshot-button')).toHaveTextContent('queued')
    expect(screen.queryByText(/Expected:/)).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    const gets = fetchMock.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    expect(fetchMock.mock.calls.length).toBeGreaterThan(gets)
  })

  it('waits for the expected snapshot, not for any other new one', async () => {
    render(<Host />)
    await click()
    detail = k({ workspaceSnapshots: [{ name: 'other-1', readyToUse: true }] })
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    expect(screen.getByText(/Expected:/)).toHaveTextContent('snap-1 (Pending)')
    const gets = fetchMock.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    expect(fetchMock.mock.calls.length).toBeGreaterThan(gets)
  })

  it('hides the expected name once the 60 s window closes', async () => {
    render(<Host />)
    await click()
    expect(screen.getByText(/Expected:/)).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(61_000) })
    expect(screen.queryByText(/Expected:/)).toBeNull()
  })

  it('shows the note as sanitized text', async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) =>
      init?.method === 'POST' ? Promise.resolve(res(202, { note: '\u001b[31mRed note' })) : Promise.resolve(res(200, detail)))
    render(<Host />)
    await click()
    expect(screen.getByTestId('snapshot-button').textContent).toBe('Take snapshotRed note')
  })

  it('treats an empty answer as no note and no expected name', async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) =>
      init?.method === 'POST' ? Promise.resolve(res(202, null)) : Promise.resolve(res(200, detail)))
    render(<Host />)
    await click()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByTestId('snapshot-button').textContent).toBe('Take snapshot')
  })

  it('posts again once the previous request has settled', async () => {
    render(<Host />)
    await click()
    await click()
    expect(posts()).toHaveLength(2)
  })

  it('clears the previous answer while a new request is pending', async () => {
    render(<Host />)
    await click()
    expect(screen.getByText(/snapshots on resume/)).toBeInTheDocument()
    expect(screen.getByText(/Expected:/)).toBeInTheDocument()
    fetchMock.mockImplementation((_url: string, init?: RequestInit) =>
      init?.method === 'POST' ? new Promise<Response>(() => {}) : Promise.resolve(res(200, detail)))
    await click()
    expect(screen.getByTestId('snapshot-button').textContent).toBe('Requesting…')
  })

  it('clears a previous error while a new request is pending', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(res(422, { error: 'raw' })))
    render(<Host />)
    await click()
    expect(screen.getByRole('alert')).toBeInTheDocument()
    fetchMock.mockImplementation(() => new Promise<Response>(() => {}))
    await click()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('drops the previous knight state when another knight is selected', async () => {
    const { rerender } = render(<Host />)
    await click()
    expect(screen.getByTestId('snapshot-button')).toHaveTextContent('snapshots on resume')
    rerender(<Host name="lancelot" />)
    expect(screen.getByTestId('snapshot-button').textContent).toBe('Take snapshot')
    expect(screen.queryByText(/Expected:/)).toBeNull()
    const gets = fetchMock.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(fetchMock.mock.calls.length).toBe(gets)
  })

  it('clears a previous error when another knight is selected', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(res(404, { error: 'raw' })))
    const { rerender } = render(<Host />)
    await click()
    expect(screen.getByRole('alert')).toBeInTheDocument()
    rerender(<Host name="lancelot" />)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a watch is not cut short by the 60 s timer of an earlier watch', async () => {
    detail = k({ workspaceSnapshots: [{ name: 'snap-1', readyToUse: true }] })
    let posted = 0
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') { posted++; return Promise.resolve(res(202, { expectedName: posted === 1 ? 'snap-1' : 'snap-2' })) }
      return Promise.resolve(res(200, detail))
    })
    render(<Host />)
    await click()
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    await act(async () => { await vi.advanceTimersByTimeAsync(7000) })
    await click()
    await act(async () => { await vi.advanceTimersByTimeAsync(50_000) })
    const gets = fetchMock.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    expect(fetchMock.mock.calls.length).toBeGreaterThan(gets)
  })
})

describe('snapshotErrorMessage', () => {
  const fallback = 'Failed to request a snapshot'

  it('returns the message of an error', () => {
    expect(snapshotErrorMessage(new Error('boom'))).toBe('boom')
    expect(snapshotErrorMessage(Object.assign(new Error('boom'), { status: 500 }))).toBe('boom')
  })

  it('uses the fixed sentence for an error without a message', () => {
    expect(snapshotErrorMessage(new Error(''))).toBe(fallback)
  })

  it('uses the fixed sentence for anything that is not an error', () => {
    expect(snapshotErrorMessage('boom')).toBe(fallback)
    expect(snapshotErrorMessage({ message: 'boom' })).toBe(fallback)
    expect(snapshotErrorMessage(undefined)).toBe(fallback)
    expect(snapshotErrorMessage(null)).toBe(fallback)
  })
})
