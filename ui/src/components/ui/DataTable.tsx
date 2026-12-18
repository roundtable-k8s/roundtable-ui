import type { ReactNode } from 'react'

export interface DataTableColumn {
  key: string
  header: ReactNode
  align?: 'left' | 'right' | 'center'
  /** Extra classes for the <th>. */
  className?: string
}

const PAD = {
  comfortable: 'px-4 py-3',
  compact: 'px-3 py-2',
  tight: 'px-2 py-1',
} as const

/**
 * The shared frame of a list table: card wrapper, header row, column
 * alignment, accessible name and `scope="col"` headers. Rows stay the
 * caller's own and are passed as children (rendered inside <tbody>).
 */
export function DataTable({
  label, columns, density = 'comfortable',
  // Stryker disable next-line StringLiteral: the default is never read as a value; only size === 'xs' is checked, so '' renders text-sm like 'sm'
  size = 'sm',
  framed = true, hideHeader = false,
  describedBy, testId, className, footer, children,
}: {
  /** Accessible name of the table (aria-label). */
  label: string
  columns: DataTableColumn[]
  /** comfortable = px-4 py-3, compact = px-3 py-2, tight = px-2 py-1. */
  density?: keyof typeof PAD
  /** Body text size: sm (pages) or xs (cards, drawers, run details). */
  size?: 'sm' | 'xs'
  /** false drops the card border and background, for a table already inside a card or drawer. */
  framed?: boolean
  /** Keep the header row for screen readers only (a table whose columns are clear from the content). */
  hideHeader?: boolean
  /** Id of an element describing the table (aria-describedby). */
  describedBy?: string
  /** data-testid on the <table>. */
  testId?: string
  /** Extra classes for the scrolling wrapper (for example a top margin). */
  className?: string
  /** Rows rendered inside <tfoot> (for example a total). */
  footer?: ReactNode
  /** The <tr>s. */
  children: ReactNode
}) {
  const pad = PAD[density]
  const frame = framed ? ' bg-roundtable-slate border border-roundtable-steel rounded-xl' : ''
  return (
    <div className={`relative w-full overflow-x-auto${frame}${className ? ` ${className}` : ''}`}>
      <table aria-label={label} aria-describedby={describedBy} data-testid={testId} className={`w-full ${size === 'xs' ? 'text-xs' : 'text-sm'}`}>
        <thead className={hideHeader ? 'sr-only' : undefined}>
          <tr className="text-left text-xs uppercase tracking-wide text-gray-400 border-b border-roundtable-steel">
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={`${pad} font-medium${c.align === 'right' ? ' text-right' : c.align === 'center' ? ' text-center' : ''}${c.className ? ` ${c.className}` : ''}`}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
        {footer && <tfoot>{footer}</tfoot>}
      </table>
    </div>
  )
}
