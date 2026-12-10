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
})
