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

  it('sets the text size: sm by default, xs on request', () => {
    const { rerender } = render(<DataTable label="Things" columns={columns}><tr><td>a</td><td>1</td></tr></DataTable>)
    expect(screen.getByRole('table', { name: 'Things' })).toHaveClass('text-sm')
    rerender(<DataTable label="Things" columns={columns} size="xs"><tr><td>a</td><td>1</td></tr></DataTable>)
    expect(screen.getByRole('table', { name: 'Things' })).toHaveClass('text-xs')
  })

  it('applies tight density', () => {
    render(<DataTable label="Things" columns={columns} density="tight"><tr><td>a</td><td>1</td></tr></DataTable>)
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveClass('px-2', 'py-1')
  })

  it('is framed by default and frameless with framed={false}', () => {
    const { rerender } = render(<DataTable label="Things" columns={columns}><tr><td>a</td><td>1</td></tr></DataTable>)
    const wrapper = () => screen.getByRole('table', { name: 'Things' }).parentElement!
    expect(wrapper()).toHaveClass('border', 'rounded-xl', 'bg-roundtable-slate')
    rerender(<DataTable label="Things" columns={columns} framed={false} className="mt-2"><tr><td>a</td><td>1</td></tr></DataTable>)
    expect(wrapper()).not.toHaveClass('border')
    expect(wrapper()).not.toHaveClass('rounded-xl')
    expect(wrapper()).toHaveClass('overflow-x-auto', 'mt-2')
  })

  it('passes testId through as data-testid', () => {
    render(<DataTable label="Things" columns={columns} testId="things"><tr><td>a</td><td>1</td></tr></DataTable>)
    expect(screen.getByTestId('things')).toBe(screen.getByRole('table', { name: 'Things' }))
  })

  it('centres center columns', () => {
    render(<DataTable label="Things" columns={[{ key: 's', header: 'State', align: 'center' }]}><tr><td>ok</td></tr></DataTable>)
    expect(screen.getByRole('columnheader', { name: 'State' })).toHaveClass('text-center')
  })

  it('keeps hidden headers for screen readers', () => {
    render(<DataTable label="Things" columns={columns} hideHeader><tr><td>a</td><td>1</td></tr></DataTable>)
    expect(screen.getAllByRole('columnheader')).toHaveLength(2)
    expect(screen.getByRole('columnheader', { name: 'Name' }).closest('thead')).toHaveClass('sr-only')
  })

  it('renders the footer in a tfoot', () => {
    render(
      <DataTable label="Things" columns={columns} footer={<tr><td>Total</td><td>1</td></tr>}>
        <tr><td>a</td><td>1</td></tr>
      </DataTable>,
    )
    expect(screen.getByRole('cell', { name: 'Total' }).closest('tfoot')).not.toBeNull()
  })

  it('has no tfoot without a footer', () => {
    const { container } = render(<DataTable label="Things" columns={columns}><tr><td>a</td><td>1</td></tr></DataTable>)
    expect(container.querySelector('tfoot')).toBeNull()
  })

  it('uses comfortable padding and left alignment by default', () => {
    render(<DataTable label="Things" columns={columns}><tr><td>a</td><td>1</td></tr></DataTable>)
    expect(screen.getByRole('columnheader', { name: 'Name' }).className).toBe('px-4 py-3 font-medium')
  })

  it('shows the header row by default', () => {
    render(<DataTable label="Things" columns={columns}><tr><td>a</td><td>1</td></tr></DataTable>)
    expect(screen.getByRole('columnheader', { name: 'Name' }).closest('thead')).not.toHaveClass('sr-only')
  })

  it('right-aligns right columns and leaves the others unaligned', () => {
    render(<DataTable label="Things" columns={columns}><tr><td>a</td><td>1</td></tr></DataTable>)
    expect(screen.getByRole('columnheader', { name: 'Count' })).toHaveClass('text-right')
    expect(screen.getByRole('columnheader', { name: 'Count' })).not.toHaveClass('text-center')
    expect(screen.getByRole('columnheader', { name: 'Name' })).not.toHaveClass('text-right')
  })

  it('applies a column className to its header only', () => {
    render(
      <DataTable label="Things" columns={[{ key: 'w', header: 'Wide', className: 'w-24' }, { key: 'n', header: 'Narrow' }]}>
        <tr><td>a</td><td>1</td></tr>
      </DataTable>,
    )
    expect(screen.getByRole('columnheader', { name: 'Wide' })).toHaveClass('w-24')
    expect(screen.getByRole('columnheader', { name: 'Narrow' })).not.toHaveClass('w-24')
  })
})
