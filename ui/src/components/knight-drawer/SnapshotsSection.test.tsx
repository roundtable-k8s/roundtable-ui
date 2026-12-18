import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { SnapshotsSection } from './SnapshotsSection'
import type { Knight } from '../../hooks/useFleet'
import { baseKnight, NOW } from '../../test/fixtures/knightDrawer'

let writeText: ReturnType<typeof vi.fn>
beforeEach(() => {
  writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
})

const snap = (over: object = {}) => ({ name: 'snap-1', createdAt: '2026-02-27T12:00:00Z', readyToUse: true, ...over })

function renderSection(detail: Partial<Knight>) {
  const knightDetail = { ...baseKnight, ...detail } as Knight
  return render(<SnapshotsSection knight={baseKnight} knightDetail={knightDetail} onDetail={() => {}} now={NOW} />)
}

describe('SnapshotsSection', () => {
  it('lists each snapshot name with a copy button named after it', () => {
    renderSection({ workspaceSnapshots: [snap()] })
    expect(screen.getByText('snap-1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy snapshot name snap-1' })).toBeInTheDocument()
  })

  it('copies the snapshot name to the clipboard', async () => {
    renderSection({ workspaceSnapshots: [snap()] })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy snapshot name snap-1' })) })
    expect(writeText).toHaveBeenCalledWith('snap-1')
    expect(screen.getByText('Copied')).toBeInTheDocument()
  })

  it('shows each snapshot age from `now`, or a dash when it has no creation time', () => {
    renderSection({ workspaceSnapshots: [snap(), snap({ name: 'snap-2', createdAt: undefined })] })
    expect(within(screen.getByText('snap-1').closest('li')!).getByText('2d 0h')).toBeInTheDocument()
    expect(within(screen.getByText('snap-2').closest('li')!).getByText('—')).toBeInTheDocument()
  })

  it('labels each snapshot Ready or Pending from its readyToUse flag', () => {
    renderSection({ workspaceSnapshots: [snap({ name: 'ready-1' }), snap({ name: 'pending-1', readyToUse: false })] })
    expect(within(screen.getByText('ready-1').closest('li')!).getByText('Ready')).toBeInTheDocument()
    expect(within(screen.getByText('pending-1').closest('li')!).getByText('Pending')).toBeInTheDocument()
  })

  it('shows the snapshot condition status alone when it has no reason', () => {
    renderSection({ workspaceSnapshots: [snap()], workspaceSnapshotsCondition: { status: 'True' } })
    expect(screen.getByText('WorkspaceSnapshots: True')).toBeInTheDocument()
    expect(screen.queryByText(/Stryker/)).toBeNull()
  })

  it('shows the condition reason in parentheses after its status', () => {
    renderSection({ workspaceSnapshots: [], workspaceSnapshotsCondition: { status: 'True', reason: 'Ready' } })
    expect(screen.getByText('WorkspaceSnapshots: True (Ready)')).toBeInTheDocument()
  })

  it('shows a False condition with its reason and message, and a True one with its own', () => {
    const { unmount } = renderSection({ workspaceSnapshots: [], workspaceSnapshotsCondition: { status: 'False', reason: 'SnapshotFailed', message: 'volume snapshot class missing' } })
    expect(screen.getByText('WorkspaceSnapshots: False (SnapshotFailed)')).toBeInTheDocument()
    expect(screen.getByText('volume snapshot class missing')).toBeInTheDocument()
    unmount()

    renderSection({ workspaceSnapshots: [], workspaceSnapshotsCondition: { status: 'True', reason: 'Ready', message: 'all snapshots ready' } })
    expect(screen.getByText('WorkspaceSnapshots: True (Ready)')).toBeInTheDocument()
    expect(screen.getByText('all snapshots ready')).toBeInTheDocument()
  })

  it('shows the snapshot count in the heading', () => {
    renderSection({ workspaceSnapshots: [snap(), snap({ name: 'snap-2' })] })
    expect(screen.getByText(/Workspace snapshots \(2\)/)).toBeInTheDocument()
  })
})
