import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { useState } from 'react'
import { CommandPalette } from './CommandPalette'

const apiGet = vi.fn()
vi.mock('../lib/api', () => ({ apiGet: (...a: unknown[]) => apiGet(...a) }))
vi.mock('../pages/Chains', () => ({ CHAINS_LIST_URL: '/api/chains?x=1' }))

const data: Record<string, unknown> = {
  '/api/fleet': [{ name: 'galahad', namespace: 'rt' }],
  '/api/chains': [{ name: 'gal-chain', namespace: 'rt' }],
  '/api/schedules': { schedules: [{ name: 'gal-sched', namespace: 'rt' }] },
  '/api/missions': [{ name: 'gal-mission', namespace: 'rt' }],
  '/api/triggers': [{ name: 'gal-trigger', namespace: 'rt' }],
}
let failing = ''

const pages = [{ path: '/fleet', label: 'Fleet' }]
function Harness() {
  const [open, setOpen] = useState(true)
  const loc = useLocation()
  return <>
    <span data-testid="loc">{loc.pathname}{loc.search}</span>
    {open && <CommandPalette onClose={() => setOpen(false)} pages={pages} table="" />}
  </>
}
const renderIt = () => render(<MemoryRouter><Harness /></MemoryRouter>)

beforeEach(() => {
  failing = ''
  apiGet.mockReset()
  apiGet.mockImplementation((url: string) => {
    const key = url.split('?')[0]
    if (key === failing) return Promise.reject(new Error('boom'))
    return Promise.resolve(data[key])
  })
})

describe('CommandPalette', () => {
  it('lists pages first, filters, and Enter navigates and closes', async () => {
    renderIt()
    expect(screen.getByText('Fleet')).toBeTruthy()
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'gal' } })
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(5))
    expect(screen.getByText('knight')).toBeTruthy()
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.getByTestId('loc').textContent).toBe('/chains?chain=gal-chain')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('closes on Escape', () => {
    renderIt()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('still lists the other sources when one fails', async () => {
    failing = '/api/chains'
    renderIt()
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'gal' } })
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(4))
    expect(screen.getByRole('alert').textContent).toContain('chains')
  })

  it('fetches each list once', async () => {
    renderIt()
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(5))
  })

  it('does not warn about duplicate keys for same-named entries in two namespaces', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    data['/api/fleet'] = [{ name: 'twin', namespace: 'a' }, { name: 'twin', namespace: 'b' }]
    try {
      renderIt()
      fireEvent.change(screen.getByRole('combobox'), { target: { value: 'twin' } })
      await waitFor(() => expect(screen.getAllByRole('option', { name: /twin/ })).toHaveLength(2))
      expect(err.mock.calls.some(c => String(c[0]).includes('same key'))).toBe(false)
    } finally {
      data['/api/fleet'] = [{ name: 'galahad', namespace: 'rt' }]
      err.mockRestore()
    }
  })

  it('reuses fresh lists when reopened within 30 s and asks for 100 chains', async () => {
    const first = renderIt()
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'gal' } })
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(5))
    expect(apiGet).toHaveBeenCalledTimes(5)
    expect(apiGet.mock.calls.some((c) => String(c[0]).includes('/api/chains') && String(c[0]).includes('limit=100'))).toBe(true)
    first.unmount()
    renderIt()
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'gal' } })
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(5))
    expect(apiGet).toHaveBeenCalledTimes(5)
  })

  it('searches given sources without fetching and shows the given failures', async () => {
    render(<MemoryRouter>
      <CommandPalette onClose={() => {}} pages={pages} table="" sources={{ knights: [{ name: 'galahad' }] }} failed={['chains']} />
    </MemoryRouter>)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load: chains')
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'gal' } })
    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(apiGet).not.toHaveBeenCalled()
  })

  it('moves the active row with ArrowDown and ArrowUp', () => {
    render(<MemoryRouter>
      <CommandPalette onClose={() => {}} pages={pages} table="" sources={{ knights: [{ name: 'alpha1' }, { name: 'alpha2' }] }} />
    </MemoryRouter>)
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'alpha' } })
    const selected = () => screen.getAllByRole('option').map(o => o.getAttribute('aria-selected'))
    expect(selected()).toEqual(['true', 'false'])
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(selected()).toEqual(['false', 'true'])
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(selected()).toEqual(['true', 'false'])
  })

  it('resets the active row to the first when the query changes', () => {
    render(<MemoryRouter>
      <CommandPalette onClose={() => {}} pages={pages} table="" sources={{ knights: [{ name: 'alpha1' }, { name: 'alpha2' }] }} />
    </MemoryRouter>)
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'alpha' } })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true')
    fireEvent.change(input, { target: { value: 'alph' } })
    expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true')
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'false')
  })
})
