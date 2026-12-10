import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { DataTable } from '.'

const columns = [
  { key: 'name', header: 'Name' },
  { key: 'count', header: 'Count', align: 'right' as const },
]

describe('DataTable', () => {
  it('uses the label as the accessible name', () => {
    render(<DataTable label="Things" columns={columns}><tr><td>a</td><td>1</td></tr></DataTable>)
    expect(screen.getByRole('table', { name: 'Things' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'a' })).toBeInTheDocument()
  })

  it('gives every header scope="col"', () => {
    render(<DataTable label="Things" columns={columns}><tr><td>a</td><td>1</td></tr></DataTable>)
    const headers = screen.getAllByRole('columnheader')
    expect(headers).toHaveLength(2)
    headers.forEach((h) => expect(h).toHaveAttribute('scope', 'col'))
  })

  it('describes the table by describedBy', () => {
    render(
      <>
        <span id="hint">Hint</span>
        <DataTable label="Things" columns={columns} describedBy="hint"><tr><td>a</td><td>1</td></tr></DataTable>
      </>,
    )
    expect(screen.getByRole('table', { name: 'Things' })).toHaveAccessibleDescription('Hint')
  })
})
