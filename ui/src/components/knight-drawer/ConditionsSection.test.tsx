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

  it('marks a True status as ok, a False status as bad and any other status as unknown', () => {
    render(<ConditionsSection conditions={conditions} />)
    expect(screen.getByText('True')).toHaveAttribute('data-tone', 'ok')
    expect(screen.getByText('False')).toHaveAttribute('data-tone', 'bad')
    expect(screen.getByText('Unknown')).toHaveAttribute('data-tone', 'unknown')
  })

  it('treats a status that is not True or False as unknown, not as a match for either', () => {
    render(<ConditionsSection conditions={[{ type: 'Odd', status: 'true' }, { type: 'Empty', status: '' }]} />)
    expect(screen.getByText('true')).toHaveAttribute('data-tone', 'unknown')
    expect(screen.getByText('Empty', { selector: 'td' }).closest('tr')?.querySelector('[data-tone]')).toHaveAttribute('data-tone', 'unknown')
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
