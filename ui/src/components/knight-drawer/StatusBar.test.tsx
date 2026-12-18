import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { StatusBar } from './StatusBar'
import type { Knight } from '../../hooks/useFleet'
import { baseKnight, NOW } from '../../test/fixtures/knightDrawer'

function renderStatus(knight: Partial<Knight>) {
  return render(<StatusBar knight={{ ...baseKnight, ...knight }} now={NOW} />)
}

/** The coloured dot is the element before the status label. */
function dotOf(label: string): HTMLElement {
  return screen.getByText(label).previousElementSibling as HTMLElement
}

describe('StatusBar status label', () => {
  it('says Online for an online knight', () => {
    renderStatus({ status: 'online', ready: true })
    expect(screen.getByText('Online')).toBeInTheDocument()
  })

  it('says Online for an online status even when not ready', () => {
    renderStatus({ status: 'online', ready: false })
    expect(screen.getByText('Online')).toBeInTheDocument()
    expect(screen.queryByText('Offline')).toBeNull()
  })

  it('says Offline for an offline knight that was ready', () => {
    renderStatus({ status: 'offline', ready: true })
    expect(screen.getByText('Offline')).toBeInTheDocument()
    expect(screen.queryByText('Online')).toBeNull()
  })

  it('says Starting for a starting knight', () => {
    renderStatus({ status: 'starting', ready: false })
    expect(screen.getByText('Starting')).toBeInTheDocument()
  })

  it('says Scaled to zero for a scaled-to-zero knight, even one still marked ready', () => {
    renderStatus({ status: 'scaled-to-zero', ready: true })
    expect(screen.getByText('Scaled to zero')).toBeInTheDocument()
    expect(screen.queryByText('Online')).toBeNull()
  })

  it('falls back to ready state for a status it does not know', () => {
    renderStatus({ status: 'paused' as Knight['status'], ready: true })
    expect(screen.getByText('Online')).toBeInTheDocument()
  })

  it('falls back to Offline for an unknown status when not ready', () => {
    renderStatus({ status: 'paused' as Knight['status'], ready: false })
    expect(screen.getByText('Offline')).toBeInTheDocument()
  })
})

describe('StatusBar dot tone', () => {
  it('is up for an online ready knight', () => {
    renderStatus({ status: 'online', ready: true })
    expect(dotOf('Online')).toHaveAttribute('data-tone', 'up')
  })

  it('is down for an offline knight', () => {
    renderStatus({ status: 'offline', ready: false })
    expect(dotOf('Offline')).toHaveAttribute('data-tone', 'down')
  })

  it('is starting for a starting knight', () => {
    renderStatus({ status: 'starting', ready: false })
    expect(dotOf('Starting')).toHaveAttribute('data-tone', 'starting')
  })

  it('is stale for a scaled-to-zero knight, not starting or up', () => {
    renderStatus({ status: 'scaled-to-zero', ready: false })
    expect(dotOf('Scaled to zero')).toHaveAttribute('data-tone', 'stale')
  })

  it('is stale for a scaled-to-zero knight even when it is still marked ready', () => {
    renderStatus({ status: 'scaled-to-zero', ready: true })
    expect(dotOf('Scaled to zero')).toHaveAttribute('data-tone', 'stale')
  })

  it('follows ready state for an unknown status', () => {
    renderStatus({ status: 'paused' as Knight['status'], ready: true })
    expect(dotOf('Online')).toHaveAttribute('data-tone', 'up')
  })
})

describe('StatusBar uptime and age', () => {
  it('shows uptime from the start time when ready', () => {
    renderStatus({ status: 'online', ready: true, startedAt: '2026-03-01T09:30:00Z', createdAt: '2026-03-01T00:00:00Z' })
    expect(screen.getByText('2h 30m uptime')).toBeInTheDocument()
  })

  it('shows age from the creation time when not ready', () => {
    renderStatus({ status: 'offline', ready: false, startedAt: '2026-03-01T09:30:00Z', createdAt: '2026-03-01T11:15:00Z' })
    expect(screen.getByText('45m age')).toBeInTheDocument()
  })
})
