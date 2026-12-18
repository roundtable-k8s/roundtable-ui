import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { KnightPicker } from './KnightPicker'
import type { Knight } from '../../hooks/useFleet'

const knight = (over: Partial<Knight>): Knight => ({
  name: 'galahad', domain: 'security', status: 'online', ready: true, restarts: 0, age: '1d', image: '', ...over,
} as Knight)

const galahad = knight({ name: 'galahad', status: 'online' })
const lancelot = knight({ name: 'lancelot', status: 'offline' })

function renderPicker(over: Partial<Parameters<typeof KnightPicker>[0]> = {}) {
  const props = {
    knights: [galahad, lancelot],
    filteredKnights: [galahad, lancelot],
    knightConfig: { galahad: { emoji: '🛡️' } },
    selectedKnight: 'galahad',
    onSelectKnight: vi.fn(),
    knightSearchQuery: '',
    onKnightSearchChange: vi.fn(),
    view: 'timeline' as const,
    onViewChange: vi.fn(),
    searchQuery: '',
    onSearchChange: vi.fn(),
    filterType: '',
    onFilterTypeChange: vi.fn(),
    ...over,
  }
  render(<KnightPicker {...props} />)
  return props
}

describe('KnightPicker: knight options', () => {
  it('labels each knight with its emoji, name and status dot', () => {
    renderPicker()
    expect(screen.getByRole('option', { name: '🛡️ galahad 🟢' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: '🤖 lancelot 🔴' })).toBeInTheDocument()
  })

  it('shows a red dot for a knight that is not online', () => {
    renderPicker({ filteredKnights: [knight({ name: 'percival', status: 'starting' })], knights: [] })
    expect(screen.getByRole('option', { name: '🤖 percival 🔴' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /🟢/ })).not.toBeInTheDocument()
  })

  it('falls back to the robot emoji when the knight has no configured emoji', () => {
    renderPicker({ knightConfig: { galahad: {} }, filteredKnights: [galahad], knights: [galahad] })
    expect(screen.getByRole('option', { name: '🤖 galahad 🟢' })).toBeInTheDocument()
  })

  it('falls back to the robot emoji for a knight missing from the config', () => {
    renderPicker({ knightConfig: {}, filteredKnights: [lancelot], knights: [lancelot], selectedKnight: 'lancelot' })
    expect(screen.getByRole('option', { name: '🤖 lancelot 🔴' })).toBeInTheDocument()
  })

  it('reports the chosen knight when the selection changes', () => {
    const props = renderPicker()
    fireEvent.change(screen.getByRole('combobox', { name: 'Knight' }), { target: { value: 'lancelot' } })
    expect(props.onSelectKnight).toHaveBeenCalledWith('lancelot')
  })
})

describe('KnightPicker: search inputs', () => {
  it('reports the knight filter text as it is typed', () => {
    const props = renderPicker()
    fireEvent.change(screen.getByRole('textbox', { name: 'Filter knights' }), { target: { value: 'sec' } })
    expect(props.onKnightSearchChange).toHaveBeenCalledWith('sec')
  })

  it('reports the entry search text as it is typed', () => {
    const props = renderPicker()
    fireEvent.change(screen.getByRole('textbox', { name: 'Search entries' }), { target: { value: 'deploy' } })
    expect(props.onSearchChange).toHaveBeenCalledWith('deploy')
  })

  it('reports the entry type when a type is picked', () => {
    const props = renderPicker()
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by entry type' }), { target: { value: 'tool_use' } })
    expect(props.onFilterTypeChange).toHaveBeenCalledWith('tool_use')
  })
})

describe('KnightPicker: view tabs', () => {
  it('shows one tab per view, each with its own label', () => {
    renderPicker()
    expect(screen.getByRole('button', { name: 'Timeline' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tree' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tools' })).toBeInTheDocument()
  })

  it('reports the view that was clicked', () => {
    const props = renderPicker()
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
    expect(props.onViewChange).toHaveBeenCalledWith('tools')
  })

  it('shows the entry search and type filter outside the tree view', () => {
    renderPicker({ view: 'tools' })
    expect(screen.getByRole('textbox', { name: 'Search entries' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Filter by entry type' })).toBeInTheDocument()
  })

  it('hides the entry search and type filter in the tree view', () => {
    renderPicker({ view: 'tree' })
    expect(screen.queryByRole('textbox', { name: 'Search entries' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Filter by entry type' })).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Filter knights' })).toBeInTheDocument()
  })
})
