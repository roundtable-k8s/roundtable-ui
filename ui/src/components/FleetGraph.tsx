import { useCallback, useEffect, useMemo, useRef } from 'react'
import {
  ReactFlow,
  type ReactFlowInstance,
  type Node,
  type Edge,
  Background,
  BackgroundVariant,
  useNodesState,
  useEdgesState,
  type NodeTypes,
  Handle,
  Position,
  type NodeProps,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { buildKnightConfigFromFleet, getKnightConfig, knightNameForDomain, domainIndex } from '../lib/knights'
import { parseEvent } from '../lib/events'
import type { NatsEvent } from '../hooks/useWebSocket'
import type { Knight } from '../hooks/useFleet'

// --- Heat color mapping ---
function heatColor(level: number): string {
  // 0 = cool (idle), 1 = hot (very busy)
  if (level <= 0) return '#334155' // steel gray
  if (level < 0.2) return '#22c55e' // green
  if (level < 0.5) return '#eab308' // yellow
  if (level < 0.8) return '#f97316' // orange
  return '#ef4444' // red
}

function heatGlow(level: number): string {
  if (level <= 0) return 'none'
  const color = heatColor(level)
  return `0 0 ${8 + level * 16}px ${color}40, 0 0 ${4 + level * 8}px ${color}60`
}

// --- Custom Knight Node ---
interface KnightNodeData {
  label: string
  emoji: string
  domain: string
  color: string
  heat: number
  status: string
  busy: boolean
  recentTasks: number
  [key: string]: unknown
}

export function KnightNode({ data }: NodeProps<Node<KnightNodeData>>) {
  const heat = data.heat ?? 0
  const borderColor = data.status === 'online' ? heatColor(heat) : '#475569'

  return (
    <div
      className="relative flex flex-col items-center"
      style={{ filter: data.status === 'offline' ? 'grayscale(0.6) opacity(0.5)' : 'none' }}
    >
      <Handle type="target" position={Position.Top} className="!bg-transparent !border-0 !w-0 !h-0" />
      <div
        className="flex items-center justify-center rounded-full transition-all duration-300"
        style={{
          width: 56,
          height: 56,
          border: `2.5px solid ${borderColor}`,
          background: '#1e293b',
          boxShadow: heatGlow(heat),
        }}
      >
        <span className="text-2xl">{data.emoji}</span>
        {data.busy && (
          <span
            className="absolute top-0 right-0 w-3 h-3 rounded-full bg-amber-400 border border-roundtable-navy"
            style={{ animation: 'pulse 1.5s ease-in-out infinite' }}
          />
        )}
      </div>
      <span className="text-xs text-gray-300 mt-1 capitalize font-medium">{data.label}</span>
      <span className="text-[10px] text-gray-400">
        {data.status !== 'online' ? data.status || 'offline' : data.busy ? 'busy' : 'online'}
      </span>
      {data.recentTasks > 0 && (
        <span className="text-[10px] text-gray-400">{data.recentTasks} tasks</span>
      )}
      <Handle type="source" position={Position.Bottom} className="!bg-transparent !border-0 !w-0 !h-0" />
    </div>
  )
}

// --- Custom Hub Node (Tim) ---
interface HubNodeData {
  connected: boolean
  totalMessages: number
  [key: string]: unknown
}

function HubNode({ data }: NodeProps<Node<HubNodeData>>) {
  return (
    <div className="flex flex-col items-center">
      <Handle type="target" position={Position.Top} className="!bg-transparent !border-0 !w-0 !h-0" />
      <div
        className="flex items-center justify-center rounded-full"
        style={{
          width: 64,
          height: 64,
          border: `2.5px solid ${data.connected ? '#4ade80' : '#ef4444'}`,
          background: '#1e293b',
          boxShadow: data.connected ? '0 0 12px #4ade8040' : '0 0 12px #ef444440',
        }}
      >
        <span className="text-3xl">🔥</span>
      </div>
      <span className="text-xs text-gray-300 mt-1 font-bold">Tim</span>
      <span className="text-[10px] text-gray-400">{data.totalMessages} msgs</span>
      <Handle type="source" position={Position.Bottom} className="!bg-transparent !border-0 !w-0 !h-0" />
    </div>
  )
}

const nodeTypes: NodeTypes = {
  knight: KnightNode,
  hub: HubNode,
}

// --- Layout: force-directed-ish radial with activity clustering ---
function layoutNodes(
  knightNames: string[],
  activity: Record<string, { heat: number; recentTasks: number; busy: boolean; status: string }>,
): Node[] {
  const cx = 400
  const cy = 300
  const radius = 240

  // Hub
  const nodes: Node[] = [
    {
      id: 'tim',
      type: 'hub',
      position: { x: cx - 32, y: cy - 32 },
      // Stryker disable next-line ObjectLiteral,BooleanLiteral: the node-data effect overwrites connected and totalMessages in the same commit, so the initial values are never rendered
      data: { connected: true, totalMessages: 0 },
      draggable: true,
    },
  ]

  // Place knights radially, but pull busy ones slightly closer
  knightNames.forEach((name, i) => {
    const cfg = getKnightConfig(name)
    // Stryker disable next-line ConditionalExpression,ObjectLiteral,StringLiteral: reconcileNodes always lays out with empty activity, and the node-data effect overwrites heat, status and busy in the same commit
    const act = activity[name] || { heat: 0, recentTasks: 0, busy: false, status: 'offline' }
    const angle = (2 * Math.PI * i) / knightNames.length - Math.PI / 2
    // Stryker disable next-line ConditionalExpression,ArithmeticOperator: reconcileNodes always lays out with empty activity, so act.busy is never true here and the radius * 0.8 branch is unreachable
    const r = act.busy ? radius * 0.8 : radius // busy knights pulled closer

    nodes.push({
      id: name,
      type: 'knight',
      position: {
        x: cx + r * Math.cos(angle) - 28,
        y: cy + r * Math.sin(angle) - 28,
      },
      data: {
        label: name,
        emoji: cfg.emoji,
        domain: cfg.domain,
        color: cfg.color,
        heat: act.heat,
        status: act.status,
        busy: act.busy,
        recentTasks: act.recentTasks,
      },
      draggable: true,
    })
  })

  return nodes
}

export function buildEdges(
  knightNames: string[],
  recentEvents: NatsEvent[],
  domains?: ReadonlyMap<string, string>,
): Edge[] {
  const nodeIds = new Set(['tim', ...knightNames])
  const edges: Edge[] = []

  // Base edges from Tim to each knight (faint)
  knightNames.forEach((name) => {
    edges.push({
      id: `tim-${name}`,
      source: 'tim',
      target: name,
      style: { stroke: '#334155', strokeWidth: 1 },
      animated: false,
    })
  })

  // Count recent messages per directed pair. The pair is kept as a key
  // (never re-split from a string) so hyphenated knight names such as
  // "coder-1" resolve to the right node.
  const pairs = new Map<string, { src: string; tgt: string; count: number }>()
  for (const event of recentEvents.slice(0, 50)) {
    const parsed = parseEvent(event, domains)
    const isTask = event.type === 'task'
    const knight = parsed.knight
    // Stryker disable next-line ConditionalExpression: a null knight yields an endpoint that is no node, so the pair is dropped by the unknown-node check below
    if (!knight) continue

    // Stryker disable next-line StringLiteral: '' and any other unmatched string both resolve to no knight
    const from = (parsed.data.from as string) || ''
    const sourceKnight = domains?.get(from) ?? knightNameForDomain(from)

    let src: string
    let tgt: string
    if (isTask) {
      src = sourceKnight ?? 'tim'
      tgt = knight
    } else {
      src = knight
      tgt = sourceKnight ?? 'tim'
    }

    const pairKey = `${src}\u0000${tgt}`
    const entry = pairs.get(pairKey)
    if (entry) entry.count++
    else pairs.set(pairKey, { src, tgt, count: 1 })
  }

  for (const { src, tgt, count } of pairs.values()) {
    // Only draw edges between nodes that exist (unknown knights are skipped)
    if (!nodeIds.has(src) || !nodeIds.has(tgt)) continue

    const intensity = Math.min(count / 5, 1)
    const visual = {
      style: {
        stroke: heatColor(intensity),
        strokeWidth: 1 + intensity * 3,
      },
      // Stryker disable next-line ConditionalExpression,EqualityOperator: a pair always has count >= 1, so the boundary cannot be observed
      animated: count > 0,
      label: count > 1 ? `${count}` : undefined,
      labelStyle: { fill: '#9ca3af', fontSize: 10 },
      labelBgStyle: { fill: '#0f172a', fillOpacity: 0.8 },
      labelBgPadding: [4, 2] as [number, number],
    }

    // Upgrade the existing Tim edge (or a reverse edge) if there is one
    const existingIdx = edges.findIndex(
      (e) => (e.source === src && e.target === tgt) || (e.source === tgt && e.target === src),
    )
    if (existingIdx >= 0) {
      edges[existingIdx] = { ...edges[existingIdx], ...visual }
    } else {
      // New knight-to-knight edge (#41 — animated task journey)
      edges.push({ id: `${src}->${tgt}`, source: src, target: tgt, ...visual })
    }
  }

  return edges
}

// Reuse one empty object so the default prop does not change identity every render
const NO_STATUSES: Record<string, string> = {}

// Keep existing nodes (and any position the user dragged them to); add new
// knights from the fresh layout; drop knights that left the fleet.
function reconcileNodes(prev: Node[], knightNames: string[]): Node[] {
  const prevById = new Map(prev.map((n) => [n.id, n]))
  return layoutNodes(knightNames, {}).map((node) => prevById.get(node.id) ?? node)
}

// --- Main Component ---
interface FleetGraphProps {
  knights: Knight[]
  events: NatsEvent[]
  connected: boolean
  knightStatuses?: Record<string, string>
  onKnightClick?: (knightName: string) => void
}

export function FleetGraph({ knights, events, connected, knightStatuses = NO_STATUSES, onKnightClick }: FleetGraphProps) {
  const rfRef = useRef<ReactFlowInstance<Node, Edge> | null>(null)

  // Build dynamic knight config and names from fleet data. The names are keyed
  // on their joined string so a poll that returns the same fleet keeps identity.
  const nameKey = knights.map(k => k.name).join('\n')
  const knightNames = useMemo(() => (nameKey ? nameKey.split('\n') : []), [nameKey])
  // Stryker disable next-line ArrowFunction,ArrayDeclaration: knightConfig is not read; the node display config comes from getKnightConfig
  const knightConfig = useMemo(() => buildKnightConfigFromFleet(knights), [knights])
  // Stryker disable next-line StringLiteral,LogicalOperator: only a missing domain reaches the fallback; any fixed string or undefined keys it the same
  const domainKey = knights.map(k => `${k.name}\t${k.domain ?? ''}`).join('\n')
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the joined name/domain pairs so a poll with the same fleet keeps identity
  const domains = useMemo(() => domainIndex(knights), [domainKey])

  // Compute activity from events
  const activity = useMemo(() => {
    const act: Record<string, { heat: number; recentTasks: number; busy: boolean; status: string; pendingTasks: Set<string> }> = {}

    for (const name of knightNames) {
      act[name] = {
        heat: 0,
        recentTasks: 0,
        // Stryker disable next-line BooleanLiteral: busy is recomputed from pendingTasks for every knight right after
        busy: false,
        status: knightStatuses[name] || 'offline',
        pendingTasks: new Set(),
      }
    }

    // Process events to compute activity
    for (const event of events) {
      const parsed = parseEvent(event, domains)
      const knight = parsed.knight
      if (!knight || !act[knight]) continue

      if (event.type === 'task') {
        act[knight].recentTasks++
        const taskId = (parsed.data.task_id as string) || parsed.taskId
        if (taskId) act[knight].pendingTasks.add(taskId)
      } else {
        const taskId = (parsed.data.task_id as string) || parsed.taskId
        // Stryker disable next-line ConditionalExpression: deleting an absent (empty) id from the set changes nothing
        if (taskId) act[knight].pendingTasks.delete(taskId)
      }
    }

    // Compute heat levels
    for (const name of knightNames) {
      const a = act[name]
      a.busy = a.pendingTasks.size > 0
      a.heat = Math.min(a.recentTasks / 10, 1) // normalize to 0-1
      if (a.busy) a.heat = Math.max(a.heat, 0.5) // busy = at least warm
    }

    return act
  }, [events, knightStatuses, knightNames, domains])

  // Stryker disable next-line ArrayDeclaration: the first reconcile replaces the initial nodes, and only an id match could keep one
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([])

  // Add/remove nodes when the fleet changes. Existing nodes keep their position.
  useEffect(() => {
    setNodes((prev) => reconcileNodes(prev, knightNames))
  }, [knightNames, setNodes])

  // Re-fit the view when the number of knights changes
  useEffect(() => {
    if (knightNames.length === 0) return
    const frame = requestAnimationFrame(() => rfRef.current?.fitView({ padding: 0.2 }))
    return () => cancelAnimationFrame(frame)
  }, [knightNames.length])

  // Update node data (heat, status) without changing positions
  useEffect(() => {
    setNodes((nds) =>
      nds.map((node) => {
        if (node.id === 'tim') {
          return { ...node, data: { ...node.data, connected, totalMessages: events.length } }
        }
        // Stryker disable next-line ConditionalExpression: reconcile runs first in the same batch, so every non-hub node has an activity entry
        const act = activity[node.id]
        if (act) {
          return {
            ...node,
            data: {
              ...node.data,
              heat: act.heat,
              status: act.status,
              busy: act.busy,
              recentTasks: act.recentTasks,
            },
          }
        }
        return node
      }),
    )
  }, [activity, connected, events.length, setNodes])

  // Update edges — debounced to avoid layout thrash (#44)
  const edgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (knightNames.length === 0) return
    // Stryker disable next-line ConditionalExpression,CallExpression: the effect cleanup already clears the previous timer, so this clear is redundant
    if (edgeTimerRef.current) clearTimeout(edgeTimerRef.current)
    edgeTimerRef.current = setTimeout(() => {
      const newEdges = buildEdges(knightNames, events, domains)
      setEdges(newEdges)
    }, 300)
    // Stryker disable next-line ConditionalExpression: clearTimeout(null) is harmless, so the guard cannot be observed
    return () => { if (edgeTimerRef.current) clearTimeout(edgeTimerRef.current) }
  }, [events, setEdges, knightNames, domains])

  // Drop edges whose endpoints are gone while the debounced rebuild is pending
  const visibleEdges = useMemo(() => {
    const ids = new Set(nodes.map((n) => n.id))
    return edges.filter((e) => ids.has(e.source) && ids.has(e.target))
  }, [nodes, edges])

  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      if (node.id !== 'tim' && onKnightClick) {
        onKnightClick(node.id)
      }
    },
    [onKnightClick],
  )

  // Empty state
  if (knights.length === 0) {
    return (
      <div className="w-full h-[600px] min-h-[480px] bg-roundtable-navy rounded-xl border border-roundtable-steel overflow-hidden flex items-center justify-center">
        <div className="text-center">
          <p className="text-gray-400 mb-2">No knights in fleet</p>
          <p className="text-xs text-gray-400">Waiting for knight data...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="w-full h-[600px] min-h-[480px] bg-roundtable-navy rounded-xl border border-roundtable-steel overflow-hidden">
      <ReactFlow
        nodes={nodes}
        edges={visibleEdges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={onNodeClick}
        nodeTypes={nodeTypes}
        onInit={(instance) => { rfRef.current = instance }}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        minZoom={0.5}
        maxZoom={1.5}
        proOptions={{ hideAttribution: true }}
        className="fleet-graph"
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#1e293b" />
      </ReactFlow>

      {/* Legend */}
      <div className="absolute bottom-3 left-3 flex items-center gap-3 text-[10px] text-gray-400 bg-roundtable-navy/80 backdrop-blur px-3 py-1.5 rounded-lg border border-roundtable-steel/50">
        <span className="flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-[#334155]" /> Idle
        </span>
        <span className="flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-[#22c55e]" /> Low
        </span>
        <span className="flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-[#eab308]" /> Medium
        </span>
        <span className="flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-[#f97316]" /> High
        </span>
        <span className="flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-[#ef4444]" /> Hot
        </span>
      </div>
    </div>
  )
}
