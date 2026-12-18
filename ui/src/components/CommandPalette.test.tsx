import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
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
let failing: string[] = []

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
  failing = []
  apiGet.mockReset()
  apiGet.mockImplementation((url: string) => {
    const key = url.split('?')[0]
    if (failing.includes(key)) return Promise.reject(new Error('boom'))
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
    failing = ['/api/chains']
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

  const three = { knights: [{ name: 'alpha1' }, { name: 'alpha2' }, { name: 'alpha3' }] }
  const renderGiven = (sources = three, onClose = () => {}) => render(<MemoryRouter>
    <CommandPalette onClose={onClose} pages={pages} table="" sources={sources} />
    <LocationProbe />
  </MemoryRouter>)
  function LocationProbe() {
    const loc = useLocation()
    return <span data-testid="loc">{loc.pathname}{loc.search}</span>
  }
  const selected = () => screen.getAllByRole('option').map(o => o.getAttribute('aria-selected'))

  it('focuses the search box on open', () => {
    renderGiven()
    expect(screen.getByRole('combobox')).toHaveFocus()
  })

  it('shows Loading… and no "No matches" while fetching, and no alert before anything failed', async () => {
    let release: (v: unknown) => void = () => {}
    apiGet.mockImplementation(() => new Promise(r => { release = r }))
    renderIt()
    expect(screen.getByRole('status')).toHaveTextContent('Loading…')
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'zzz' } })
    expect(screen.queryByText('No matches')).toBeNull()
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(5))
    release([])
  })

  it('hides Loading…, shows no alert and shows "No matches" once loaded with nothing found', async () => {
    renderIt()
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText('No matches')).toBeNull()
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'zzz' } })
    expect(screen.getByText('No matches')).toBeInTheDocument()
    expect(screen.queryAllByRole('option')).toHaveLength(0)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'gal' } })
    expect(screen.queryByText('No matches')).toBeNull()
  })

  it('shows no alert for given sources without failures, and no "No matches" while results exist', () => {
    renderGiven()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText('No matches')).toBeNull()
  })

  it('names every source that failed, separated by commas', async () => {
    failing = ['/api/fleet', '/api/chains', '/api/schedules', '/api/missions', '/api/triggers']
    renderIt()
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load: knights, chains, schedules, missions, triggers')
  })

  it.each([
    ['/api/fleet', 'galahad'], ['/api/chains', 'gal-chain'], ['/api/schedules', 'gal-sched'],
    ['/api/missions', 'gal-mission'], ['/api/triggers', 'gal-trigger'],
  ])('keeps the other four lists when %s fails', async (url, missing) => {
    failing = [url]
    renderIt()
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'gal' } })
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(screen.getAllByRole('option')).toHaveLength(4)
    expect(screen.queryByText(missing)).toBeNull()
  })

  it('treats a schedules answer without a list as empty', async () => {
    const saved = data['/api/schedules']
    data['/api/schedules'] = {}
    try {
      renderIt()
      await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(5))
      await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
      fireEvent.change(screen.getByRole('combobox'), { target: { value: 'gal' } })
      expect(screen.getAllByRole('option')).toHaveLength(4)
    } finally {
      data['/api/schedules'] = saved
    }
  })

  it('ignores lists that arrive after the table changed, and refetches for the new table', async () => {
    const waiting: ((v: unknown) => void)[] = []
    apiGet.mockImplementation((url: string) => {
      if (url.includes('table=old')) return new Promise(r => { waiting.push(() => r(key(url, 'oldname'))) })
      return Promise.resolve(key(url, 'newname'))
    })
    const key = (url: string, name: string) => {
      const k = url.split('?')[0]
      return k === '/api/schedules' ? { schedules: [{ name }] } : k === '/api/fleet' ? [{ name }] : []
    }
    const ui = (table: string) => <MemoryRouter><CommandPalette onClose={() => {}} pages={pages} table={table} /></MemoryRouter>
    const view = render(ui('old'))
    await waitFor(() => expect(waiting.length).toBeGreaterThan(0))
    view.rerender(ui('new'))
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'name' } })
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('newname')]))
    waiting.forEach(f => f(undefined))
    await new Promise(r => setTimeout(r, 20))
    expect(screen.queryByText('oldname')).toBeNull()
    expect(screen.getAllByRole('option').length).toBeGreaterThan(0)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('does not report failures that happen after it was closed', async () => {
    const rejects: (() => void)[] = []
    apiGet.mockImplementation(() => new Promise((_, rej) => { rejects.push(() => rej(new Error('late'))) }))
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const view = renderIt()
    await waitFor(() => expect(rejects.length).toBe(5))
    view.unmount()
    rejects.forEach(f => f())
    await new Promise(r => setTimeout(r, 20))
    expect(err).not.toHaveBeenCalled()
    err.mockRestore()
  })

  it('stops at the last row on ArrowDown, at the first on ArrowUp, and prevents the default', () => {
    renderGiven()
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'alpha' } })
    expect(fireEvent.keyDown(input, { key: 'ArrowUp' })).toBe(false)
    expect(selected()).toEqual(['true', 'false', 'false'])
    expect(fireEvent.keyDown(input, { key: 'ArrowDown' })).toBe(false)
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(selected()).toEqual(['false', 'false', 'true'])
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(selected()).toEqual(['false', 'false', 'true'])
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(selected()).toEqual(['false', 'true', 'false'])
  })

  it('points aria-activedescendant at the selected option, and drops it with no results', () => {
    renderGiven()
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'alpha' } })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    const opts = screen.getAllByRole('option')
    expect(opts.map(o => o.id)).toEqual(['palette-opt-0', 'palette-opt-1', 'palette-opt-2'])
    expect(input.getAttribute('aria-activedescendant')).toBe('palette-opt-1')
    fireEvent.change(input, { target: { value: 'zzz' } })
    expect(input.hasAttribute('aria-activedescendant')).toBe(false)
  })

  it('Enter opens the selected row, prevents the default and closes; other keys do nothing', () => {
    const onClose = vi.fn()
    renderGiven(three, onClose)
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'alpha' } })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(fireEvent.keyDown(input, { key: 'a' })).toBe(true)
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByTestId('loc').textContent).toBe('/')
    expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('loc').textContent).toBe('/fleet?knight=alpha2')
  })

  it('Enter with no result does nothing', () => {
    const onClose = vi.fn()
    renderGiven(three, onClose)
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'zzz' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onClose).not.toHaveBeenCalled()
  })

  it('selects the row under the mouse and opens a clicked row', () => {
    const onClose = vi.fn()
    renderGiven(three, onClose)
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'alpha' } })
    fireEvent.mouseEnter(screen.getAllByRole('option')[2])
    expect(selected()).toEqual(['false', 'false', 'true'])
    fireEvent.click(screen.getAllByRole('option')[1])
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('loc').textContent).toBe('/fleet?knight=alpha2')
  })

  it('opens a focused row with Enter only', () => {
    const onClose = vi.fn()
    renderGiven(three, onClose)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'alpha' } })
    const row = screen.getAllByRole('option')[2]
    expect(row).toHaveAttribute('tabindex', '-1')
    expect(fireEvent.keyDown(row, { key: 'x' })).toBe(true)
    expect(onClose).not.toHaveBeenCalled()
    expect(fireEvent.keyDown(row, { key: 'Enter' })).toBe(false)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('loc').textContent).toBe('/fleet?knight=alpha3')
  })

  it('keeps the selection inside the list when the results shrink', () => {
    const ui = (knights: { name: string }[]) => <MemoryRouter>
      <CommandPalette onClose={() => {}} pages={pages} table="" sources={{ knights }} />
    </MemoryRouter>
    const view = render(ui(three.knights))
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'alpha' } })
    fireEvent.mouseEnter(screen.getAllByRole('option')[2])
    view.rerender(ui([{ name: 'alpha1' }]))
    expect(selected()).toEqual(['true'])
    expect(input.getAttribute('aria-activedescendant')).toBe('palette-opt-0')
  })

  describe('scrolling the selected row into view', () => {
    afterEach(() => { delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView })

    it('scrolls the selected row with block "nearest"', () => {
      const scroll = vi.fn(function (this: Element) { return this })
      Element.prototype.scrollIntoView = scroll
      renderGiven()
      fireEvent.change(screen.getByRole('combobox'), { target: { value: 'alpha' } })
      scroll.mockClear()
      fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' })
      expect(scroll).toHaveBeenCalledWith({ block: 'nearest' })
      expect(scroll.mock.contexts[0]).toBe(screen.getAllByRole('option')[1])
    })

    it('does not fail when there is no row to scroll to', () => {
      Element.prototype.scrollIntoView = vi.fn()
      renderGiven()
      expect(() => fireEvent.change(screen.getByRole('combobox'), { target: { value: 'zzz' } })).not.toThrow()
    })

    it('does not fail when the browser has no scrollIntoView', () => {
      renderGiven()
      expect(() => fireEvent.change(screen.getByRole('combobox'), { target: { value: 'alpha' } })).not.toThrow()
    })
  })
})
