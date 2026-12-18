import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { ConditionsSection } from './ConditionsSection'
import type { KnightCondition } from '../../hooks/useFleet'

const conditions: KnightCondition[] = [
  { type: 'Ready', status: 'True', reason: 'Running' },
  { type: 'Isolated', status: 'False', reason: 'NoPolicy' },
  { type: 'Progressing', status: 'Unknown', message: 'waiting for the controller' },
]

describe('ConditionsSection', () => {
  it('shows a titled table with Type, Status and Reason columns', () => {
    render(<ConditionsSection conditions={conditions} />)
    expect(screen.getByText('Conditions')).toBeInTheDocument()
    const table = screen.getByRole('table', { name: 'Conditions' })
    expect(within(table).getByRole('columnheader', { name: 'Type' })).toBeInTheDocument()
    expect(within(table).getByRole('columnheader', { name: 'Status' })).toBeInTheDocument()
    expect(within(table).getByRole('columnheader', { name: 'Reason' })).toBeInTheDocument()
  })

  it('hides the Reason column below the sm breakpoint', () => {
    render(<ConditionsSection conditions={conditions} />)
    const table = screen.getByRole('table', { name: 'Conditions' })
    const reason = within(table).getByRole('columnheader', { name: 'Reason' })
    expect(reason).toHaveClass('hidden', 'sm:table-cell')
  })

  it('renders one row per condition with its type, status and reason', () => {
    render(<ConditionsSection conditions={conditions} />)
    const table = screen.getByRole('table', { name: 'Conditions' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(3)
    expect(within(rows[0]).getByText('Ready')).toBeInTheDocument()
    expect(within(rows[0]).getByText('True')).toBeInTheDocument()
    expect(within(rows[0]).getByText('Running')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Isolated')).toBeInTheDocument()
    expect(within(rows[1]).getByText('False')).toBeInTheDocument()
    expect(within(rows[1]).getByText('NoPolicy')).toBeInTheDocument()
  })

  it('colours a True status green, a False status red and any other status yellow', () => {
    render(<ConditionsSection conditions={conditions} />)
    expect(screen.getByText('True')).toHaveClass('text-green-400', 'bg-green-500/10', 'border-green-500/20')
    expect(screen.getByText('False')).toHaveClass('text-red-400', 'bg-red-500/10', 'border-red-500/20')
    expect(screen.getByText('Unknown')).toHaveClass('text-yellow-400', 'bg-yellow-500/10', 'border-yellow-500/20')
  })

  it('draws a divider under every row except the last', () => {
    render(<ConditionsSection conditions={conditions} />)
    const table = screen.getByRole('table', { name: 'Conditions' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows[0]).toHaveClass('border-b', 'border-roundtable-steel/30')
    expect(rows[1]).toHaveClass('border-b', 'border-roundtable-steel/30')
    expect(rows[2]).not.toHaveClass('border-b')
  })

  it('draws no divider on a single row', () => {
    render(<ConditionsSection conditions={[conditions[0]]} />)
    const table = screen.getByRole('table', { name: 'Conditions' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(1)
    expect(rows[0]).not.toHaveClass('border-b')
  })

  it('shows the message when a condition has no reason', () => {
    render(<ConditionsSection conditions={[conditions[2]]} />)
    expect(screen.getByText('waiting for the controller')).toBeInTheDocument()
  })

  it('shows an em dash when a condition has neither reason nor message', () => {
    render(<ConditionsSection conditions={[{ type: 'Quiet', status: 'True' }]} />)
    expect(screen.getByText('—')).toBeInTheDocument()
  })

  it('renders only the heading and header when there are no conditions', () => {
    render(<ConditionsSection conditions={[]} />)
    const table = screen.getByRole('table', { name: 'Conditions' })
    expect(within(table).getAllByRole('row')).toHaveLength(1)
    expect(within(table).getByRole('columnheader', { name: 'Type' })).toBeInTheDocument()
  })
})
