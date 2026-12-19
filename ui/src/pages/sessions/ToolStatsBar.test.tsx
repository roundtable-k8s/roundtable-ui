import { render, screen } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import { ToolStatsBar } from './ToolStatsBar'

describe('ToolStatsBar', () => {
  it('renders nothing when no tool was called', () => {
    const { container } = render(<ToolStatsBar toolStats={{ total: 0, byName: [] }} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the total and each tool with its count when tools were called', () => {
    render(<ToolStatsBar toolStats={{ total: 3, byName: [['bash', 2], ['read', 1]] }} />)
    expect(screen.getByText('Tool Usage (3 calls)')).toBeInTheDocument()
    expect(screen.getByText('bash')).toBeInTheDocument()
    expect(screen.getByText('×2')).toBeInTheDocument()
    expect(screen.getByText('read')).toBeInTheDocument()
    expect(screen.getByText('×1')).toBeInTheDocument()
  })

  it('shows at most the first 10 tools', () => {
    const byName: [string, number][] = Array.from({ length: 11 }, (_, i) => [`tool${i + 1}`, 1])
    render(<ToolStatsBar toolStats={{ total: 11, byName }} />)
    expect(screen.getByText('tool1')).toBeInTheDocument()
    expect(screen.getByText('tool10')).toBeInTheDocument()
    expect(screen.queryByText('tool11')).not.toBeInTheDocument()
  })
})
