import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MissionResults, KnightStatusList } from './MissionSections'
import { ApiError } from '../lib/api'
import type { KnightStatus } from '../hooks/useMissions'

const mockApiGet = vi.fn()
vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/api')>()),
  apiGet: (...a: unknown[]) => mockApiGet(...a),
}))

describe('MissionResults', () => {
  it('shows a loading line while the results are still on the way', async () => {
    mockApiGet.mockReturnValue(new Promise(() => {}))
    render(<MissionResults name="m1" />)
    expect(await screen.findByText('Loading results...')).toBeInTheDocument()
  })

  it('reads a 404 as no results stored yet', async () => {
    mockApiGet.mockRejectedValue(new ApiError(404, 'nope'))
    render(<MissionResults name="m1" />)
    expect(await screen.findByText('No results stored yet')).toBeInTheDocument()
  })

  it('shows a 500 whose message is "notfound" as an error', async () => {
    mockApiGet.mockRejectedValue(new ApiError(500, 'notfound'))
    render(<MissionResults name="m1" />)
    expect(await screen.findByText(/Could not load results: notfound/)).toBeInTheDocument()
    expect(screen.queryByText('No results stored yet')).toBeNull()
  })
})

const knight = (over: Partial<KnightStatus>): KnightStatus => ({
  name: 'galahad',
  ready: true,
  tasksCompleted: 3,
  ephemeral: false,
  ...over,
})

describe('KnightStatusList', () => {
  it('shows a ready knight as Ready with its task count', () => {
    render(<KnightStatusList statuses={[knight({ ready: true, tasksCompleted: 7 })]} />)
    expect(screen.getByText('Ready')).toBeInTheDocument()
    expect(screen.getByText('7 tasks')).toBeInTheDocument()
    expect(screen.queryByText('Not Ready')).toBeNull()
  })

  it('shows a knight that is not ready and not asleep as Not Ready', () => {
    render(<KnightStatusList statuses={[knight({ ready: false })]} asleep={() => false} />)
    expect(screen.getByText('Not Ready')).toBeInTheDocument()
    expect(screen.queryByText('Asleep')).toBeNull()
  })

  it('shows a sleeping knight as Asleep, not Not Ready', () => {
    render(<KnightStatusList statuses={[knight({ ready: false })]} asleep={(n) => n === 'galahad'} />)
    expect(screen.getByText('Asleep')).toBeInTheDocument()
    expect(screen.queryByText('Not Ready')).toBeNull()
  })

  it('treats a missing asleep check as nobody asleep', () => {
    render(<KnightStatusList statuses={[knight({ ready: false })]} />)
    expect(screen.getByText('Not Ready')).toBeInTheDocument()
  })

  it('marks an ephemeral knight', () => {
    render(<KnightStatusList statuses={[knight({ name: 'lancelot', ephemeral: true })]} />)
    expect(screen.getByText('ephemeral')).toBeInTheDocument()
  })

  it('does not mark a knight that is not ephemeral', () => {
    render(<KnightStatusList statuses={[knight({ name: 'percival', ephemeral: false })]} />)
    expect(screen.queryByText('ephemeral')).toBeNull()
  })
})
