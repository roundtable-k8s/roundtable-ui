import { describe, it, expect } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useSessionDerived } from './useSessionDerived'
import type { SessionEntry, SessionTreeNode } from '../../hooks/useKnightSession'

const entry = (id: string, type: string, extra: Partial<SessionEntry> = {}): SessionEntry => ({
  id, parentId: null, type, timestamp: '2026-12-18T10:00:00Z', ...extra,
})

const node = (id: string, parentId: string | null, extra: Partial<SessionTreeNode> = {}): SessionTreeNode => ({
  id, parentId, type: 'message', timestamp: '2026-12-18T10:00:00Z', childrenCount: 0, summary: `s-${id}`, ...extra,
})

type Shaped = { id: string; children: Shaped[] }
const shape = (nodes: { id: string; children: unknown[] }[]): Shaped[] =>
  nodes.map(n => ({ id: n.id, children: shape(n.children as { id: string; children: unknown[] }[]) }))

function run(
  entries: SessionEntry[] = [],
  treeNodes: SessionTreeNode[] = [],
  view: 'timeline' | 'tree' | 'tools' = 'timeline',
  filterType = '',
  searchQuery = '',
) {
  return renderHook(() => useSessionDerived(entries, treeNodes, view, filterType, searchQuery)).result.current
}

describe('useSessionDerived tree', () => {
  it('returns no roots for an empty node list', () => {
    expect(run([], []).tree).toEqual([])
  })

  it('returns a flat list of roots when no node has a parent', () => {
    const { tree } = run([], [node('a', null), node('b', null)])
    expect(shape(tree)).toEqual([{ id: 'a', children: [] }, { id: 'b', children: [] }])
  })

  it('nests children under their parent at any depth, in input order', () => {
    const { tree } = run([], [
      node('r1', null),
      node('c1', 'r1'),
      node('g1', 'c1'),
      node('c2', 'r1'),
      node('r2', null),
    ])
    expect(shape(tree)).toEqual([
      {
        id: 'r1',
        children: [
          { id: 'c1', children: [{ id: 'g1', children: [] }] },
          { id: 'c2', children: [] },
        ],
      },
      { id: 'r2', children: [] },
    ])
  })

  it('treats a node whose parent is missing from the list as a root', () => {
    const { tree } = run([], [node('r1', null), node('orphan', 'gone')])
    expect(shape(tree)).toEqual([{ id: 'r1', children: [] }, { id: 'orphan', children: [] }])
  })

  it('keeps every node field and adds an empty children list', () => {
    const { tree } = run([], [node('r1', null, { label: 'start', childrenCount: 2, summary: 'hello' })])
    expect(tree).toEqual([
      {
        id: 'r1',
        parentId: null,
        type: 'message',
        timestamp: '2026-12-18T10:00:00Z',
        label: 'start',
        childrenCount: 2,
        summary: 'hello',
        children: [],
      },
    ])
  })

  it('rebuilds the tree when the node list changes', () => {
    const { result, rerender } = renderHook(
      ({ nodes }: { nodes: SessionTreeNode[] }) => useSessionDerived([], nodes, 'tree', '', ''),
      { initialProps: { nodes: [node('a', null)] } },
    )
    expect(shape(result.current.tree)).toEqual([{ id: 'a', children: [] }])
    rerender({ nodes: [node('a', null), node('b', 'a')] })
    expect(shape(result.current.tree)).toEqual([{ id: 'a', children: [{ id: 'b', children: [] }] }])
  })
})

describe('useSessionDerived filteredEntries by view', () => {
  const entries = [
    entry('1', 'user_message', { text: 'hi' }),
    entry('2', 'tool_use', { toolName: 'bash' }),
    entry('3', 'tool_result', { output: 'ok' }),
    entry('4', 'assistant_message', { text: 'done' }),
  ]

  it('timeline view keeps every entry in order', () => {
    expect(run(entries).filteredEntries.map(e => e.id)).toEqual(['1', '2', '3', '4'])
  })

  it('tools view keeps only tool_use and tool_result entries', () => {
    expect(run(entries, [], 'tools').filteredEntries.map(e => e.id)).toEqual(['2', '3'])
  })

  it('tools view keeps a tool_use entry and a tool_result entry on their own', () => {
    expect(run([entries[1]], [], 'tools').filteredEntries.map(e => e.id)).toEqual(['2'])
    expect(run([entries[2]], [], 'tools').filteredEntries.map(e => e.id)).toEqual(['3'])
  })

  it('tree view does not filter by type', () => {
    expect(run(entries, [], 'tree').filteredEntries.map(e => e.id)).toEqual(['1', '2', '3', '4'])
  })
})

describe('useSessionDerived filteredEntries by type', () => {
  const entries = [
    entry('1', 'user_message', { text: 'hi' }),
    entry('2', 'tool_use', { toolName: 'bash' }),
    entry('3', 'user_message', { text: 'again' }),
  ]

  it('keeps only entries of the chosen type', () => {
    expect(run(entries, [], 'timeline', 'user_message').filteredEntries.map(e => e.id)).toEqual(['1', '3'])
  })

  it('returns nothing when no entry has the chosen type', () => {
    expect(run(entries, [], 'timeline', 'thinking').filteredEntries).toEqual([])
  })

  it('applies the type filter on top of the tools view', () => {
    const more = [...entries, entry('4', 'tool_result', { output: 'x' })]
    expect(run(more, [], 'tools', 'tool_result').filteredEntries.map(e => e.id)).toEqual(['4'])
    expect(run(more, [], 'tools', 'user_message').filteredEntries).toEqual([])
  })
})

describe('useSessionDerived filteredEntries by search', () => {
  const entries = [
    entry('1', 'assistant_message', { text: 'Deploying the Chart' }),
    entry('2', 'tool_use', { toolName: 'KubeApply' }),
    entry('3', 'tool_use', { toolName: 'bash', input: 'ls -la /tmp/needle' }),
    entry('4', 'tool_result', { output: 'exit 0 needle found' }),
    entry('5', 'thinking'),
  ]

  it('with no query, keeps entries that have no text fields at all', () => {
    expect(run(entries).filteredEntries.map(e => e.id)).toEqual(['1', '2', '3', '4', '5'])
  })

  it('matches the text field, ignoring case', () => {
    expect(run(entries, [], 'timeline', '', 'deploying').filteredEntries.map(e => e.id)).toEqual(['1'])
    expect(run(entries, [], 'timeline', '', 'CHART').filteredEntries.map(e => e.id)).toEqual(['1'])
  })

  it('matches the toolName field, ignoring case', () => {
    expect(run(entries, [], 'timeline', '', 'kubeapply').filteredEntries.map(e => e.id)).toEqual(['2'])
    expect(run(entries, [], 'timeline', '', 'KUBEAPPLY').filteredEntries.map(e => e.id)).toEqual(['2'])
  })

  it('matches the input field only', () => {
    expect(run(entries, [], 'timeline', '', 'ls -la').filteredEntries.map(e => e.id)).toEqual(['3'])
  })

  it('matches the output field only', () => {
    expect(run(entries, [], 'timeline', '', 'exit 0').filteredEntries.map(e => e.id)).toEqual(['4'])
  })

  it('matches an entry if any one of its fields matches, not only when all do', () => {
    expect(run(entries, [], 'timeline', '', 'needle').filteredEntries.map(e => e.id)).toEqual(['3', '4'])
  })

  it('returns nothing when no field matches', () => {
    expect(run(entries, [], 'timeline', '', 'nothing-like-this').filteredEntries).toEqual([])
  })

  it('combines with the view and type filters', () => {
    expect(run(entries, [], 'tools', 'tool_use', 'needle').filteredEntries.map(e => e.id)).toEqual(['3'])
  })
})

describe('useSessionDerived toolStats', () => {
  it('reports zero tools for an empty session', () => {
    expect(run([]).toolStats).toEqual({ total: 0, byName: [] })
  })

  it('counts tool_use entries only and sorts names by count, most used first', () => {
    const entries = [
      entry('1', 'tool_use', { toolName: 'bash' }),
      entry('2', 'tool_result', { toolName: 'read' }),
      entry('3', 'tool_use', { toolName: 'read' }),
      entry('4', 'tool_use', { toolName: 'read' }),
      entry('5', 'user_message', { toolName: 'grep' }),
      entry('6', 'tool_use', { toolName: 'edit' }),
      entry('7', 'tool_use', { toolName: 'edit' }),
    ]
    expect(run(entries).toolStats).toEqual({
      total: 5,
      byName: [['read', 2], ['edit', 2], ['bash', 1]],
    })
  })

  it('sorts a name with the most calls first even when it was seen last', () => {
    const entries = [
      entry('1', 'tool_use', { toolName: 'a' }),
      entry('2', 'tool_use', { toolName: 'b' }),
      entry('3', 'tool_use', { toolName: 'c' }),
      entry('4', 'tool_use', { toolName: 'c' }),
      entry('5', 'tool_use', { toolName: 'c' }),
      entry('6', 'tool_use', { toolName: 'b' }),
    ]
    expect(run(entries).toolStats.byName).toEqual([['c', 3], ['b', 2], ['a', 1]])
  })

  it('groups tool calls with no name under "unknown"', () => {
    const entries = [
      entry('1', 'tool_use'),
      entry('2', 'tool_use', { toolName: '' }),
      entry('3', 'tool_use', { toolName: 'bash' }),
    ]
    expect(run(entries).toolStats).toEqual({ total: 3, byName: [['unknown', 2], ['bash', 1]] })
  })

  it('recomputes from entries, not from the filtered view', () => {
    const entries = [entry('1', 'tool_use', { toolName: 'bash' }), entry('2', 'user_message', { text: 'x' })]
    expect(run(entries, [], 'tools', 'user_message').toolStats).toEqual({ total: 1, byName: [['bash', 1]] })
  })
})
