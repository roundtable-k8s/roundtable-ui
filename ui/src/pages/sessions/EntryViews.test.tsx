import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import { ToolCallCard, TreeNodeView, TreeView, EntryList } from './EntryViews'
import { formatTimestampOrDate } from '../../lib/format'
import type { SessionEntry, SessionTreeNode, KnightSessionStats } from '../../hooks/useKnightSession'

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

  it('shows the entries, and no empty state, when there are entries', () => {
    render(<EntryList entries={[entry({ role: 'user', text: 'Generate the digest' })]} isArchived={false} stats={null} hasFilter={false} />)
    expect(screen.getByText('Generate the digest')).toBeInTheDocument()
    expect(screen.queryByText('No session entries found. Dispatch a task to see activity.')).not.toBeInTheDocument()
  })

  it('says an archived session has no entries', () => {
    render(<EntryList entries={[]} isArchived stats={null} hasFilter={false} />)
    expect(screen.getByText('This archived session has no entries.')).toBeInTheDocument()
  })

  it('asks for a task when a live session has no entries', () => {
    render(<EntryList entries={[]} isArchived={false} stats={null} hasFilter={false} />)
    expect(screen.getByText('No session entries found. Dispatch a task to see activity.')).toBeInTheDocument()
  })
})

describe('TreeNodeView indent, icon and count', () => {
  it('indents each level by 16px, capped at 12 levels', () => {
    const { unmount } = render(<TreeNodeView node={node({ summary: 'shallow' })} depth={0} />)
    expect(screen.getByText('shallow').parentElement).toHaveStyle({ paddingLeft: '0px' })
    unmount()
    render(<TreeNodeView node={node({ summary: 'level five' })} depth={5} />)
    expect(screen.getByText('level five').parentElement).toHaveStyle({ paddingLeft: '80px' })
  })

  it('keeps the indent at 12 levels for deeper nodes', () => {
    render(<TreeNodeView node={node({ summary: 'very deep' })} depth={20} />)
    expect(screen.getByText('very deep').parentElement).toHaveStyle({ paddingLeft: '192px' })
  })

  it('shows the icon for the node type, and a dot for an unknown type', () => {
    const { unmount } = render(<TreeNodeView node={node({ type: 'tool_use', summary: 'ran tests' })} />)
    expect(screen.getByText('🔧')).toBeInTheDocument()
    expect(screen.queryByText('●')).not.toBeInTheDocument()
    unmount()
    render(<TreeNodeView node={node({ type: 'mystery', summary: 'odd node' })} />)
    expect(screen.getByText('●')).toBeInTheDocument()
  })

  it('shows the child count only when there are children', () => {
    render(<TreeNodeView node={node({ childrenCount: 0 })} />)
    expect(screen.queryByText('0')).not.toBeInTheDocument()
  })
})

describe('TreeView content and states', () => {
  type Root = SessionTreeNode & { children: SessionTreeNode[] }
  function root(over: Partial<Root>): Root {
    return { id: 'r1', parentId: null, type: 'message', timestamp: '2026-07-08T06:00:00Z', childrenCount: 0, summary: 'session root', children: [], ...over }
  }
  const stats = (supported: boolean): KnightSessionStats => ({ knight: 'k', supported, session: null, runtime: { uptime: 0, activeTasks: 0, model: '' } })
  const noData = 'No session tree data. Dispatch a task to see activity.'

  it('renders the tree nodes, and no empty state, when there is a tree', () => {
    render(<TreeView tree={[root({ summary: 'session root' })]} isArchived={false} stats={stats(true)} />)
    expect(screen.getByText('session root')).toBeInTheDocument()
    expect(screen.queryByText(noData)).not.toBeInTheDocument()
  })

  it('asks for a task when a supported live session has no tree', () => {
    render(<TreeView tree={[]} isArchived={false} stats={stats(true)} />)
    expect(screen.getByText(noData)).toBeInTheDocument()
    expect(screen.queryByText('Session introspection not available for this knight.')).not.toBeInTheDocument()
  })

  it('says introspection is unavailable when the knight does not support it', () => {
    render(<TreeView tree={[]} isArchived={false} stats={stats(false)} />)
    expect(screen.getByText('Session introspection not available for this knight.')).toBeInTheDocument()
    expect(screen.queryByText(noData)).not.toBeInTheDocument()
  })

  it('asks for a task, without reading stats, when no stats are loaded', () => {
    render(<TreeView tree={[]} isArchived={false} stats={null} />)
    expect(screen.getByText(noData)).toBeInTheDocument()
  })
})
