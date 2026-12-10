import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Badge, TableBadge } from './index'

describe('Badge', () => {
  it('forwards extra span attributes such as data-* and aria-*', () => {
    render(<Badge tone="green" testId="b" data-state="ok" aria-label="status ok" title="hover">ok</Badge>)
    const badge = screen.getByTestId('b')
    expect(badge).toHaveAttribute('data-state', 'ok')
    expect(badge).toHaveAttribute('aria-label', 'status ok')
    expect(badge).toHaveAttribute('title', 'hover')
    expect(badge).toHaveTextContent('ok')
  })
})

describe('TableBadge', () => {
  it('names the table', () => {
    render(<TableBadge table="roundtable-dev" />)
    expect(screen.getByTestId('table-badge')).toHaveTextContent('roundtable-dev')
  })

  it('renders nothing without a table', () => {
    const { container } = render(<TableBadge />)
    expect(container).toBeEmptyDOMElement()
  })
})
