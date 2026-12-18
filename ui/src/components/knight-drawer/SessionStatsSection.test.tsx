import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { SessionStatsSection } from './SessionStatsSection'
import { sessionStats } from '../../test/fixtures/knightDrawer'

describe('SessionStatsSection', () => {
  it('renders the section title', () => {
    render(<SessionStatsSection session={sessionStats} />)
    expect(screen.getByRole('heading', { name: 'Session Stats' })).toBeInTheDocument()
  })

  it('shows the message count with the user and assistant split', () => {
    render(<SessionStatsSection session={sessionStats} />)
    expect(screen.getByText('Messages')).toBeInTheDocument()
    expect(screen.getByText('26')).toBeInTheDocument()
    expect(screen.getByText('12 user / 14 assistant')).toBeInTheDocument()
  })

  it('shows the tool call count', () => {
    render(<SessionStatsSection session={sessionStats} />)
    expect(screen.getByText('Tool Calls')).toBeInTheDocument()
    expect(screen.getByText('37')).toBeInTheDocument()
  })

  it('shows the total tokens with the input and output split', () => {
    render(<SessionStatsSection session={sessionStats} />)
    expect(screen.getByText('206,458')).toBeInTheDocument()
    expect(screen.getByText('182,340 in / 24,118 out')).toBeInTheDocument()
  })

  it('shows the total cost in dollars', () => {
    render(<SessionStatsSection session={sessionStats} />)
    expect(screen.getByText('Total Cost')).toBeInTheDocument()
    expect(screen.getByText('$1.48')).toBeInTheDocument()
  })
})
