import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { SessionPicker, ArchivedBanner } from './SessionPicker'
import type { SessionHistoryItem } from '../../hooks/useKnightSession'

const session = (over: Partial<SessionHistoryItem>): SessionHistoryItem => ({
  id: 'abc', startedAt: null, entryCount: 3, messageCount: 4, firstPrompt: 'hello', sizeBytes: 100, ...over,
})

const pinned = session({ id: 'abc', pod: 'galahad-pod', startedAt: '2026-12-18T10:00:00Z' })
const bare = session({ id: 'xyz', firstPrompt: 'bare session' })
const grouped = [
  { runId: 'run-1', pods: [{ pod: 'galahad-pod', sessions: [pinned] }] },
  { runId: null, pods: [{ pod: null, sessions: [bare] }] },
]

function renderPicker(over: Partial<Parameters<typeof SessionPicker>[0]> = {}) {
  const props = {
    sessions: [pinned, bare],
    groupedSessions: grouped,
    selectedSession: 'live',
    onSelectSession: vi.fn(),
    isArchived: false,
    ...over,
  }
  render(<SessionPicker {...props} />)
  return props
}

describe('SessionPicker', () => {
  it('renders nothing when there are no sessions', () => {
    const { container } = render(
      <SessionPicker sessions={[]} groupedSessions={[]} selectedSession="live" onSelectSession={vi.fn()} isArchived={false} />,
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('offers the live session and each past session under its run and pod', () => {
    renderPicker()
    expect(screen.getByRole('option', { name: '🟢 Live (active session)' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /4 msgs — hello/ })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /4 msgs — bare session/ })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Run run-1 · pod galahad-pod' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'No run' })).toBeInTheDocument()
  })

  it('reports the picked session by its pod-qualified key, or its bare id without a pod', () => {
    const props = renderPicker()
    const select = screen.getByRole('combobox', { name: 'Session' })
    fireEvent.change(select, { target: { value: 'galahad-pod/abc' } })
    expect(props.onSelectSession).toHaveBeenLastCalledWith('galahad-pod/abc')
    fireEvent.change(select, { target: { value: 'xyz' } })
    expect(props.onSelectSession).toHaveBeenLastCalledWith('xyz')
  })

  it('shows the archived badge only while an archived session is selected', () => {
    const { unmount } = render(
      <SessionPicker sessions={[pinned]} groupedSessions={grouped} selectedSession="live" onSelectSession={vi.fn()} isArchived={false} />,
    )
    expect(screen.queryByText('📼 Archived')).not.toBeInTheDocument()
    unmount()
    render(
      <SessionPicker sessions={[pinned]} groupedSessions={grouped} selectedSession="abc" onSelectSession={vi.fn()} isArchived />,
    )
    expect(screen.getByText('📼 Archived')).toBeInTheDocument()
  })
})

describe('ArchivedBanner', () => {
  it('shows when the archived session started, and hides it when unknown', () => {
    const { unmount } = render(
      <ArchivedBanner meta={{ total: 2, hasMore: false, startedAt: '2026-12-18T10:00:00Z' }} onBack={vi.fn()} />,
    )
    expect(screen.getByText(/^Started /)).toBeInTheDocument()
    unmount()
    render(<ArchivedBanner meta={{ total: 2, hasMore: false, startedAt: null }} onBack={vi.fn()} />)
    expect(screen.queryByText(/^Started /)).not.toBeInTheDocument()
  })

  it('says the transcript is truncated only when more entries exist than are shown', () => {
    const { unmount } = render(
      <ArchivedBanner meta={{ total: 1200, hasMore: true, startedAt: null }} onBack={vi.fn()} />,
    )
    expect(screen.getByText(/entries \(showing first 300\)/)).toBeInTheDocument()
    unmount()
    render(<ArchivedBanner meta={{ total: 2, hasMore: false, startedAt: null }} onBack={vi.fn()} />)
    expect(screen.getByText('2 entries')).toBeInTheDocument()
    expect(screen.queryByText(/showing first 300/)).not.toBeInTheDocument()
  })

  it('shows no start time or entry count before the metadata arrives, and goes back to live on click', () => {
    const onBack = vi.fn()
    render(<ArchivedBanner meta={null} onBack={onBack} />)
    expect(screen.getByText('📼 Replaying archived session')).toBeInTheDocument()
    expect(screen.queryByText(/^Started /)).not.toBeInTheDocument()
    expect(screen.queryByText(/entries/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '← Back to live' }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })
})
