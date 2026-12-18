import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { StatusBar } from './StatusBar'
import { SnapshotsSection } from './SnapshotsSection'
import { PerformanceSection } from './PerformanceSection'
import { baseKnight, NOW } from '../../test/fixtures/knightDrawer'

describe('knight drawer sections: fixed clock', () => {
  it('StatusBar measures uptime from `now`', () => {
    render(<StatusBar knight={{ ...baseKnight, startedAt: '2026-03-01T09:30:00Z' }} now={NOW} />)
    expect(screen.getByText('2h 30m uptime')).toBeTruthy()
  })

  it('SnapshotsSection measures snapshot age from `now`', () => {
    const knightDetail = { ...baseKnight, workspaceSnapshots: [{ name: 's1', createdAt: '2026-02-27T12:00:00Z', readyToUse: true }] }
    render(<SnapshotsSection knight={baseKnight} knightDetail={knightDetail} onDetail={() => {}} now={NOW} />)
    expect(screen.getByText('2d 0h')).toBeTruthy()
  })
})

describe('PerformanceSection', () => {
  it('shows the success rate as a rounded percentage of finished tasks', () => {
    render(<PerformanceSection knightDetail={{ ...baseKnight, tasksCompleted: 2, tasksFailed: 1 }} />)
    expect(screen.getByText('Success Rate').closest('div.rounded-xl')).toHaveTextContent('67%')
  })
  it('has no Success Rate tile before any task finished', () => {
    render(<PerformanceSection knightDetail={{ ...baseKnight, tasksCompleted: 0, tasksFailed: 0 }} />)
    expect(screen.queryByText('Success Rate')).toBeNull()
    expect(screen.getByText('Completed')).toBeInTheDocument()
  })
  it('shows the total cost as a dollar amount when one is recorded', () => {
    render(<PerformanceSection knightDetail={{ ...baseKnight, totalCost: '1.25' }} />)
    expect(screen.getByText('Total Cost').closest('div.rounded-xl')).toHaveTextContent('$1.25')
  })
  it('has no Total Cost tile when the cost is empty', () => {
    render(<PerformanceSection knightDetail={{ ...baseKnight, totalCost: '' }} />)
    expect(screen.queryByText('Total Cost')).toBeNull()
  })
  it('has no Completed tile when the completed count is missing', () => {
    render(<PerformanceSection knightDetail={{ ...baseKnight, tasksCompleted: undefined, tasksFailed: 1 }} />)
    expect(screen.queryByText('Completed')).toBeNull()
    expect(screen.getByText('Failed')).toBeInTheDocument()
  })
  it('has no Failed tile when the failed count is missing, and shows a zero failed count', () => {
    const { unmount } = render(<PerformanceSection knightDetail={{ ...baseKnight, tasksCompleted: 2, tasksFailed: undefined }} />)
    expect(screen.queryByText('Failed')).toBeNull()
    unmount()
    render(<PerformanceSection knightDetail={{ ...baseKnight, tasksCompleted: 2, tasksFailed: 0 }} />)
    expect(screen.getByText('Failed').closest('div.rounded-xl')).toHaveTextContent('0')
  })
  it('has no Success Rate tile unless both counts are present', () => {
    const { unmount } = render(<PerformanceSection knightDetail={{ ...baseKnight, tasksCompleted: undefined, tasksFailed: 3 }} />)
    expect(screen.queryByText('Success Rate')).toBeNull()
    unmount()
    render(<PerformanceSection knightDetail={{ ...baseKnight, tasksCompleted: 2, tasksFailed: undefined }} />)
    expect(screen.queryByText('Success Rate')).toBeNull()
  })
  it('computes the success rate from completed over finished, not a difference or a sum', () => {
    render(<PerformanceSection knightDetail={{ ...baseKnight, tasksCompleted: 3, tasksFailed: 1 }} />)
    expect(screen.getByText('Success Rate').closest('div.rounded-xl')).toHaveTextContent('75%')
  })
  it('shows a 50% success rate when completed and failed are equal', () => {
    render(<PerformanceSection knightDetail={{ ...baseKnight, tasksCompleted: 2, tasksFailed: 2 }} />)
    expect(screen.getByText('Success Rate').closest('div.rounded-xl')).toHaveTextContent('50%')
  })
  it('has no Success Rate tile when the completed count is null rather than missing', () => {
    // The API may send null; the type says optional, so cast for the fixture. null + 3 is 3, so only the null check hides the tile.
    render(<PerformanceSection knightDetail={{ ...baseKnight, tasksCompleted: null as unknown as number, tasksFailed: 3 }} />)
    expect(screen.queryByText('Success Rate')).toBeNull()
    expect(screen.queryByText('Completed')).toBeNull()
  })
})
