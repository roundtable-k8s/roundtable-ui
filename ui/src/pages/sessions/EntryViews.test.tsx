import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import { ToolCallCard, TreeNodeView, TreeView, EntryList } from './EntryViews'
import { formatTimestampOrDate } from '../../lib/format'
import type { SessionEntry, SessionTreeNode } from '../../hooks/useKnightSession'

function entry(over: Partial<SessionEntry>): SessionEntry {
  return { id: 'e1', parentId: null, type: 'message', timestamp: '2026-07-08T06:05:35Z', ...over }
}

type Node = SessionTreeNode & { children?: Node[] }
function node(over: Partial<Node>): Node {
  return { id: 'n1', parentId: null, type: 'message', timestamp: '2026-07-08T06:00:00Z', childrenCount: 0, summary: 'user: hello', ...over }
}
// A parent→child chain of n nodes, summaries "step 0".."step n-1".
function chain(n: number, i = 0): Node {
  const rest = i + 1 < n ? [chain(n, i + 1)] : []
  return node({ id: `n${i}`, summary: `step ${i}`, childrenCount: rest.length, children: rest })
}

describe('ToolCallCard timeline legibility', () => {
  it('shows a role-based label instead of a bare "message" when text is empty', () => {
    render(<ToolCallCard entry={entry({ type: 'message', role: 'assistant', text: '' })} />)
    // Regression: previously collapsed to the wire type "message"
    expect(screen.getByText('assistant message')).toBeInTheDocument()
    expect(screen.queryByText('message')).not.toBeInTheDocument()
  })

  it('prefers real text content when present', () => {
    render(<ToolCallCard entry={entry({ role: 'user', text: 'Generate the digest' })} />)
    expect(screen.getByText('Generate the digest')).toBeInTheDocument()
  })

  it('shows the timestamp as its own text, apart from the content', () => {
    render(<ToolCallCard entry={entry({ role: 'assistant', text: 'hi' })} />)
    const ts = screen.getByText(formatTimestampOrDate('2026-07-08T06:05:35Z'))
    expect(ts).not.toHaveTextContent('hi')
  })
})

describe('TreeNodeView', () => {
  it('shows the summary and, apart from it, the timestamp and child count', () => {
    render(<TreeNodeView node={node({ childrenCount: 3 })} />)
    expect(screen.getByText('user: hello')).toBeInTheDocument()
    expect(screen.getByText(formatTimestampOrDate('2026-07-08T06:00:00Z'))).not.toHaveTextContent('hello')
    expect(screen.getByText('3')).toBeInTheDocument()
  })

  it('opens the first two levels and collapses deeper ones until clicked', () => {
    render(<TreeNodeView node={chain(5)} />)
    expect(screen.getByText('step 2')).toBeInTheDocument()
    expect(screen.queryByText('step 3')).not.toBeInTheDocument()
    const row = screen.getByText('step 2').closest('[role="button"]')!
    expect(row).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(row)
    expect(row).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('step 3')).toBeInTheDocument()
  })

  it('collapses an open node from the keyboard', () => {
    render(<TreeNodeView node={chain(2)} />)
    const row = screen.getByText('step 0').closest('[role="button"]')!
    fireEvent.keyDown(row, { key: 'Enter' })
    expect(screen.queryByText('step 1')).not.toBeInTheDocument()
  })

  it('renders every node of a deep chain once expanded', () => {
    render(<TreeNodeView node={chain(40)} depth={2} />)
    for (let i = 0; i < 40; i++) {
      const row = screen.getByText(`step ${i}`).closest('[role="button"]')!
      if (row.getAttribute('aria-expanded') === 'false') fireEvent.click(row)
    }
    expect(screen.getByText('step 39')).toBeInTheDocument()
    // A leaf is not a disclosure.
    expect(screen.getByText('step 39').closest('[role="button"]')).not.toHaveAttribute('aria-expanded')
  })
})

describe('TreeView and EntryList empty states', () => {
  it('says the tree is live-only for an archived session', () => {
    render(<TreeView tree={[]} isArchived stats={null} />)
    expect(screen.getByText(/Tree view is available for the live session/)).toBeInTheDocument()
  })

  it('says when filters match nothing', () => {
    render(<EntryList entries={[]} isArchived={false} stats={null} hasFilter />)
    expect(screen.getByText('No entries match your filters.')).toBeInTheDocument()
  })

  it('says when the knight does not support introspection', () => {
    render(<EntryList entries={[]} isArchived={false} stats={{ knight: 'k', supported: false, session: null, runtime: { uptime: 0, activeTasks: 0, model: '' } }} hasFilter={false} />)
    expect(screen.getByText('Session introspection not available for this knight.')).toBeInTheDocument()
  })
})
