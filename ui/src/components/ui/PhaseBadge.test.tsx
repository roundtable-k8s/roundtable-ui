import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PhaseBadge } from './index'

describe('PhaseBadge', () => {
  it('shows a known phase as words, keeping the raw phase as its title', () => {
    render(<PhaseBadge phase="CleaningUp" />)
    const badge = screen.getByText('Cleaning up')
    expect(badge).toHaveAttribute('title', 'CleaningUp')
  })

  it('shows an unknown phase verbatim instead of failing', () => {
    render(<PhaseBadge phase="UnknownPhase" />)
    expect(screen.getByText('UnknownPhase')).toBeInTheDocument()
  })
})
