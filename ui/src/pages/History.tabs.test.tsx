import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { HistoryPage } from './History'

afterEach(() => vi.unstubAllGlobals())

describe('HistoryPage tab list', () => {
  it('offers Events, Runs and Overnight', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"events":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } })))
    render(<MemoryRouter initialEntries={['/history']}><HistoryPage /></MemoryRouter>)
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Events', 'Runs', 'Overnight'])
    expect(await screen.findByText('Nothing in this range')).toBeTruthy()
  })

  it('shows the Overnight view for ?tab=overnight and not the events', async () => {
    const urls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input))
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })
    }))
    render(<MemoryRouter initialEntries={['/history?tab=overnight']}><HistoryPage /></MemoryRouter>)
    expect(screen.getByRole('tab', { name: 'Overnight' }).getAttribute('aria-selected')).toBe('true')
    expect(await screen.findByRole('heading', { name: /overnight/i })).toBeTruthy()
    expect(urls.some((u) => u.includes('/api/history/events'))).toBe(false)
  })
})
