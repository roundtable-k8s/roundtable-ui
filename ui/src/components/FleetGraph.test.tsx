import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react'
import { useEffect } from 'react'
import { ReactFlowProvider } from '@xyflow/react'
import { KnightNode, FleetGraph, buildEdges } from './FleetGraph'
import type { NatsEvent } from '../hooks/useWebSocket'
import type { Knight } from '../hooks/useFleet'

// Wrap the real ReactFlow to record the props it is given and to hand onInit a fake instance
const rf = vi.hoisted(() => ({
  props: null as null | Record<string, unknown>,
  fitView: undefined as undefined | ((opts?: unknown) => void),
}))
vi.mock('@xyflow/react', async (orig) => {
  const actual = await orig<typeof import('@xyflow/react')>()
  const Real = actual.ReactFlow
  function Spy(props: Record<string, unknown> & { onInit?: (i: unknown) => void }) {
    rf.props = props
    useEffect(() => {
      if (rf.fitView) props.onInit?.({ fitView: rf.fitView })
    }, [props])
    return <Real {...(props as object)} />
  }
  return { ...actual, ReactFlow: Spy }
})

// React Flow measures nodes with ResizeObserver, which jsdom does not provide
if (!('ResizeObserver' in globalThis)) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
}

const base = { label: 'galahad', emoji: '🛡', domain: 'security', color: '#fff', heat: 0, recentTasks: 0 }
type KnightNodeProps = Parameters<typeof KnightNode>[0]
const nodeProps = (status: string, busy: boolean): KnightNodeProps => ({
  id: 'galahad', type: 'knight', data: { ...base, status, busy },
  selected: false, dragging: false, draggable: false, selectable: false, deletable: false,
  isConnectable: false, zIndex: 0, positionAbsoluteX: 0, positionAbsoluteY: 0,
})
const renderNode = (status: string, busy: boolean) =>
  render(
    <ReactFlowProvider>
      <KnightNode {...nodeProps(status, busy)} />
    </ReactFlowProvider>,
  )

afterEach(() => {
  vi.restoreAllMocks()
})

describe('KnightNode status text', () => {
  it('says online when idle', () => {
    renderNode('online', false)
    expect(screen.getByText('online')).toBeInTheDocument()
  })
  it('says busy when online and busy', () => {
    renderNode('online', true)
    expect(screen.getByText('busy')).toBeInTheDocument()
  })
  it('shows the offline status as text', () => {
    renderNode('offline', false)
    expect(screen.getByText('offline')).toBeInTheDocument()
  })
})

const fleet = (...names: string[]) =>
  names.map((name) => ({ name, domain: name, status: 'online' })) as unknown as Knight[]

const taskEvent = (domain: string, from = '', taskId = 't1'): NatsEvent => ({
  type: 'task',
  subject: `fleet-a.tasks.${domain}.${taskId}`,
  data: { from, task_id: taskId },
  timestamp: '2026-06-10T12:00:00Z',
  live: true,
})

describe('FleetGraph knight nodes', () => {
  it('draws knights that arrive after mount', async () => {
    const { container, rerender } = render(
      <FleetGraph knights={[]} events={[]} connected />,
    )
    rerender(<FleetGraph knights={fleet('galahad', 'kay')} events={[]} connected />)
    await waitFor(() =>
      expect(container.querySelectorAll('.react-flow__node-knight')).toHaveLength(2),
    )
  })

  it('does not loop when knightStatuses is omitted', () => {
    render(<FleetGraph knights={fleet('galahad')} events={[]} connected />)
    expect(document.querySelectorAll('.react-flow__node-knight')).toHaveLength(1)
  })
})

describe('buildEdges with hyphenated knights', () => {
  const names = ['galahad', 'coder-1']

  it('upgrades the Tim edge for a coder-1 task instead of splitting the name', () => {
    const edges = buildEdges(names, [taskEvent('coder-1', '', 't1'), taskEvent('coder-1', '', 't2')])
    const edge = edges.find((e) => e.source === 'tim' && e.target === 'coder-1')
    expect(edge).toBeDefined()
    expect(edge?.label).toBe('2')
    expect(edges.filter((e) => e.target === 'coder' || e.source === 'coder')).toHaveLength(0)
  })

  it('draws a knight-to-knight edge with the full hyphenated name', () => {
    const edges = buildEdges(names, [taskEvent('coder-1', 'galahad')])
    expect(edges.find((e) => e.source === 'galahad' && e.target === 'coder-1')).toBeDefined()
  })

  it('never emits an edge whose endpoint is not a node', () => {
    const nodeIds = new Set(['tim', ...names])
    const edges = buildEdges(names, [taskEvent('coder-1', 'galahad'), taskEvent('unknown-knight', 'coder-1')])
    for (const e of edges) {
      expect(nodeIds.has(e.source)).toBe(true)
      expect(nodeIds.has(e.target)).toBe(true)
    }
  })
})

describe('fleet domains', () => {
  const fleetUi = [
    { name: 'rt-ui', domain: 'ui', status: 'online' },
    { name: 'kay', domain: 'research', status: 'online' },
  ] as unknown as Knight[]
  it('marks a knight outside the built-in table busy after its task', async () => {
    render(<FleetGraph knights={fleetUi} events={[taskEvent('ui', '', 't1')]} connected knightStatuses={{ 'rt-ui': 'online' }} />)
    expect(await screen.findByText('busy')).toBeInTheDocument()
  })
  it('does not attribute a shared domain', () => {
    const shared = fleetUi.map((k) => ({ ...k, domain: 'ui' })) as unknown as Knight[]
    render(<FleetGraph knights={shared} events={[taskEvent('ui', '', 't1')]} connected knightStatuses={{ 'rt-ui': 'online' }} />)
    expect(screen.queryByText('busy')).toBeNull()
  })
  it('buildEdges uses the domain index', () => {
    const edges = buildEdges(['rt-ui'], [taskEvent('ui', '', 't1')], new Map([['ui', 'rt-ui']]))
    expect(edges.find((e) => e.source === 'tim' && e.target === 'rt-ui')?.animated ?? edges.length).toBeTruthy()
  })
})

describe('FleetGraph heat', () => {
  const resultEvent = (knight: string, taskId: string): NatsEvent => ({
    type: 'result', subject: `fleet-a.results.${taskId}`, data: { knight, task_id: taskId },
    timestamp: '2026-06-10T12:00:00Z', live: true,
  })
  const finished = (n: number) => Array.from({ length: n }, (_, i) => [
    taskEvent('galahad', '', `t${i}`), resultEvent('galahad', `t${i}`),
  ]).flat()
  const ringColour = async (events: NatsEvent[]) => {
    const { container, unmount } = render(
      <FleetGraph knights={fleet('galahad')} events={events} connected knightStatuses={{ galahad: 'online' }} />,
    )
    await waitFor(() => expect(container.querySelectorAll('.react-flow__node-knight')).toHaveLength(1))
    const ring = container.querySelector<HTMLElement>('.react-flow__node-knight [style*="border"]')!
    const colour = ring.style.border
    unmount()
    return colour
  }
  it('colours the ring by recent tasks over ten', async () => {
    expect(await ringColour(finished(1))).toContain('rgb(34, 197, 94)') // 0.1 green
    expect(await ringColour(finished(2))).toContain('rgb(234, 179, 8)') // 0.2 yellow
    expect(await ringColour(finished(5))).toContain('rgb(249, 115, 22)') // 0.5 orange
    expect(await ringColour(finished(8))).toContain('rgb(239, 68, 68)') // 0.8 red
  })
  it('keeps a knight with a task in flight at least warm (orange), and a finished one cooler', async () => {
    expect(await ringColour([taskEvent('galahad', '', 't1')])).toContain('rgb(249, 115, 22)')
    expect(await ringColour(finished(1))).not.toContain('rgb(249, 115, 22)')
  })
})

describe('KnightNode rendering details', () => {
  const ring = (c: HTMLElement) => c.querySelector<HTMLElement>('[style*="border"]')!
  const renderWith = (over: Record<string, unknown>) => {
    const props = nodeProps('online', false)
    return render(
      <ReactFlowProvider>
        <KnightNode {...props} data={{ ...props.data, ...over } as KnightNodeProps['data']} />
      </ReactFlowProvider>,
    )
  }
  it('uses a steel border and no glow when idle', () => {
    const { container } = renderWith({ heat: 0 })
    expect(ring(container).style.border).toContain('rgb(51, 65, 85)')
    expect(ring(container).style.boxShadow).toBe('none')
  })
  it('colours the ring by heat bands and glows with heat-scaled radii', () => {
    const { container } = renderWith({ heat: 0.5 })
    const el = ring(container)
    expect(el.style.border).toContain('rgb(249, 115, 22)')
    expect(el.style.boxShadow).toContain('16px')
    expect(el.style.boxShadow).toContain('8px')
    expect(el.style.boxShadow).toContain('#f9731640')
    expect(el.style.boxShadow).toContain('#f9731660')
  })
  it('glows at the smallest positive heat', () => {
    const { container } = renderWith({ heat: 0.1 })
    expect(ring(container).style.boxShadow).not.toBe('none')
    expect(ring(container).style.border).toContain('rgb(34, 197, 94)')
  })
  it('sizes the ring and gives it the dark background', () => {
    const { container } = renderWith({})
    const el = ring(container)
    expect(el.style.width).toBe('56px')
    expect(el.style.height).toBe('56px')
    expect(el.style.background).toBe('rgb(30, 41, 59)')
  })
  it('ignores heat for the border when the knight is not online', () => {
    const { container } = renderWith({ status: 'offline', heat: 0.9 })
    expect(ring(container).style.border).toContain('rgb(71, 85, 105)')
  })
  it('dims an offline knight and leaves an online one unfiltered', () => {
    const off = renderWith({ status: 'offline' })
    expect((off.container.firstChild as HTMLElement).style.filter).toBe('grayscale(0.6) opacity(0.5)')
    off.unmount()
    const on = renderWith({ status: 'online' })
    expect((on.container.firstChild as HTMLElement).style.filter).toBe('none')
  })
  it('dims only an offline knight, not one with another status', () => {
    const { container } = renderWith({ status: 'degraded' })
    expect((container.firstChild as HTMLElement).style.filter).toBe('none')
    expect(screen.getByText('degraded')).toBeInTheDocument()
  })
  it('falls back to offline text when status is empty', () => {
    renderWith({ status: '' })
    expect(screen.getByText('offline')).toBeInTheDocument()
  })
  it('shows the busy badge with pulse animation only when busy', () => {
    const idle = renderWith({ busy: false })
    expect(idle.container.querySelector('.bg-amber-400')).toBeNull()
    idle.unmount()
    const busy = renderWith({ busy: true })
    const badge = busy.container.querySelector<HTMLElement>('.bg-amber-400')!
    expect(badge).not.toBeNull()
    expect(badge.style.animation).toBe('pulse 1.5s ease-in-out infinite')
  })
  it('shows the task count only when above zero', () => {
    const none = renderWith({ recentTasks: 0 })
    expect(none.container.textContent).not.toContain('tasks')
    none.unmount()
    renderWith({ recentTasks: 1 })
    expect(screen.getByText('1 tasks')).toBeInTheDocument()
  })
  it('defaults a missing heat to idle', () => {
    const { container } = renderWith({ heat: undefined })
    expect(ring(container).style.boxShadow).toBe('none')
  })
})

describe('FleetGraph layout and hub', () => {
  const pos = (el: Element) => {
    const m = /translate\((-?[\d.e-]+)px,\s*(-?[\d.e-]+)px\)/.exec((el as HTMLElement).style.transform)!
    return { x: parseFloat(m[1]), y: parseFloat(m[2]) }
  }
  const knightEl = (c: HTMLElement, name: string) => c.querySelector(`.react-flow__node[data-id="${name}"]`)!

  it('places the hub centred and shows connection state and message count', async () => {
    const { container } = render(
      <FleetGraph knights={fleet('galahad')} events={[taskEvent('galahad', '', 't1'), taskEvent('galahad', '', 't2')]} connected />,
    )
    await waitFor(() => expect(container.querySelector('.react-flow__node-hub')).not.toBeNull())
    const hub = container.querySelector('.react-flow__node-hub')!
    expect(hub.getAttribute('data-id')).toBe('tim')
    expect(pos(hub)).toEqual({ x: 368, y: 268 })
    await waitFor(() => expect(screen.getByText('2 msgs')).toBeInTheDocument())
    const ringEl = hub.querySelector<HTMLElement>('[style*="border"]')!
    expect(ringEl.style.width).toBe('64px')
    expect(ringEl.style.height).toBe('64px')
    expect(ringEl.style.border).toContain('rgb(74, 222, 128)')
    expect(ringEl.style.background).toBe('rgb(30, 41, 59)')
    expect(ringEl.style.boxShadow).toContain('#4ade8040')
  })

  it('shows the hub as disconnected in red', async () => {
    const { container } = render(<FleetGraph knights={fleet('galahad')} events={[]} connected={false} />)
    await waitFor(() => {
      const el = container.querySelector<HTMLElement>('.react-flow__node-hub [style*="border"]')
      expect(el?.style.border).toContain('rgb(239, 68, 68)')
      expect(el?.style.boxShadow).toContain('#ef444440')
    })
  })

  it('arranges knights radially starting at the top, clockwise', async () => {
    const { container } = render(<FleetGraph knights={fleet('a', 'b', 'c', 'd')} events={[]} connected />)
    await waitFor(() => expect(container.querySelectorAll('.react-flow__node-knight')).toHaveLength(4))
    const expected = { a: [372, 32], b: [612, 272], c: [372, 512], d: [132, 272] }
    for (const [n, [x, y]] of Object.entries(expected)) {
      const p = pos(knightEl(container, n))
      expect(p.x).toBeCloseTo(x, 3)
      expect(p.y).toBeCloseTo(y, 3)
    }
  })

  it('spaces three knights at 120 degrees', async () => {
    const { container } = render(<FleetGraph knights={fleet('a', 'b', 'c')} events={[]} connected />)
    await waitFor(() => expect(container.querySelectorAll('.react-flow__node-knight')).toHaveLength(3))
    const r = 240
    const ang = (i: number) => (2 * Math.PI * i) / 3 - Math.PI / 2
    ;['a', 'b', 'c'].forEach((n, i) => {
      const p = pos(knightEl(container, n))
      expect(p.x).toBeCloseTo(400 + r * Math.cos(ang(i)) - 28, 3)
      expect(p.y).toBeCloseTo(300 + r * Math.sin(ang(i)) - 28, 3)
    })
  })

  it('passes the knight display config into the node', async () => {
    const { container } = render(<FleetGraph knights={fleet('galahad')} events={[]} connected knightStatuses={{ galahad: 'online' }} />)
    await waitFor(() => expect(container.querySelectorAll('.react-flow__node-knight')).toHaveLength(1))
    expect(container.querySelector('.react-flow__node-knight')!.textContent).toContain('🛡')
    expect(screen.getByText('galahad')).toBeInTheDocument()
  })

  it('defaults an unreported status to offline', async () => {
    render(<FleetGraph knights={fleet('galahad')} events={[]} connected />)
    expect(await screen.findByText('offline')).toBeInTheDocument()
  })

  it('shows recent task counts and marks a knight with tasks in flight busy', async () => {
    const ev = [taskEvent('galahad', '', 't1'), taskEvent('galahad', '', 't2')]
    render(<FleetGraph knights={fleet('galahad')} events={ev} connected knightStatuses={{ galahad: 'online' }} />)
    expect(await screen.findByText('2 tasks')).toBeInTheDocument()
    expect(screen.getByText('busy')).toBeInTheDocument()
  })

  it('ignores events for knights outside the fleet', async () => {
    render(<FleetGraph knights={fleet('galahad')} events={[taskEvent('nobody', '', 't1')]} connected knightStatuses={{ galahad: 'online' }} />)
    expect(await screen.findByText('online')).toBeInTheDocument()
    expect(screen.queryByText(/tasks$/)).toBeNull()
  })

  it('does not mark busy when a result for the task arrives', async () => {
    const result: NatsEvent = { type: 'result', subject: 'fleet-a.results.t1', data: { knight: 'galahad', task_id: 't1' }, timestamp: '2026-06-10T12:00:00Z', live: true }
    render(<FleetGraph knights={fleet('galahad')} events={[taskEvent('galahad', '', 't1'), result]} connected knightStatuses={{ galahad: 'online' }} />)
    expect(await screen.findByText('1 tasks')).toBeInTheDocument()
    expect(screen.queryByText('busy')).toBeNull()
  })

  it('keeps existing node positions when the fleet grows or shrinks', async () => {
    const { container, rerender } = render(<FleetGraph knights={fleet('a', 'b')} events={[]} connected />)
    await waitFor(() => expect(container.querySelectorAll('.react-flow__node-knight')).toHaveLength(2))
    const before = pos(knightEl(container, 'a'))
    rerender(<FleetGraph knights={fleet('a', 'b', 'c')} events={[]} connected />)
    await waitFor(() => expect(container.querySelectorAll('.react-flow__node-knight')).toHaveLength(3))
    expect(pos(knightEl(container, 'a'))).toEqual(before)
    rerender(<FleetGraph knights={fleet('a')} events={[]} connected />)
    await waitFor(() => expect(container.querySelectorAll('.react-flow__node-knight')).toHaveLength(1))
  })

  it('calls onKnightClick for knights but not for the hub', async () => {
    const onClick = vi.fn()
    const { container } = render(<FleetGraph knights={fleet('galahad')} events={[]} connected onKnightClick={onClick} />)
    await waitFor(() => expect(container.querySelector('.react-flow__node-hub')).not.toBeNull())
    fireEvent.click(container.querySelector('.react-flow__node-hub')!)
    expect(onClick).not.toHaveBeenCalled()
    fireEvent.click(knightEl(container, 'galahad'))
    expect(onClick).toHaveBeenCalledWith('galahad')
  })

  it('ignores a knight click when no handler is given', async () => {
    const { container } = render(<FleetGraph knights={fleet('galahad')} events={[]} connected />)
    await waitFor(() => expect(container.querySelector('.react-flow__node-knight')).not.toBeNull())
    expect(() => fireEvent.click(knightEl(container, 'galahad'))).not.toThrow()
    expect(knightEl(container, 'galahad')).toBeInTheDocument()
  })

  it('renders the empty state and the legend', () => {
    const empty = render(<FleetGraph knights={[]} events={[]} connected />)
    expect(screen.getByText('No knights in fleet')).toBeInTheDocument()
    expect(screen.getByText('Waiting for knight data...')).toBeInTheDocument()
    empty.unmount()
    render(<FleetGraph knights={fleet('galahad')} events={[]} connected />)
    for (const l of ['Idle', 'Low', 'Medium', 'High', 'Hot']) expect(screen.getByText(l)).toBeInTheDocument()
  })
})

describe('FleetGraph edges over time', () => {
  const delays = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.filter((c) => c[1] === 300)

  it('schedules one 300ms edge rebuild and cancels it when events change', () => {
    const set = vi.spyOn(globalThis, 'setTimeout')
    const clear = vi.spyOn(globalThis, 'clearTimeout')
    const { rerender } = render(<FleetGraph knights={fleet('galahad')} events={[]} connected />)
    expect(delays(set)).toHaveLength(1)
    const before = clear.mock.calls.length
    rerender(<FleetGraph knights={fleet('galahad')} events={[taskEvent('galahad')]} connected />)
    expect(delays(set)).toHaveLength(2)
    expect(clear.mock.calls.length).toBeGreaterThan(before)
  })

  it('clears the pending rebuild on unmount', () => {
    const clear = vi.spyOn(globalThis, 'clearTimeout')
    const { unmount } = render(<FleetGraph knights={fleet('galahad')} events={[]} connected />)
    const before = clear.mock.calls.length
    unmount()
    expect(clear.mock.calls.length).toBeGreaterThan(before)
  })

  it('does not schedule edges for an empty fleet', () => {
    const set = vi.spyOn(globalThis, 'setTimeout')
    render(<FleetGraph knights={[]} events={[]} connected />)
    expect(delays(set)).toHaveLength(0)
  })
})

describe('FleetGraph fitView', () => {
  it('refits only when the knight count changes, and cancels the pending frame', async () => {
    const raf = vi.spyOn(globalThis, 'requestAnimationFrame')
    const caf = vi.spyOn(globalThis, 'cancelAnimationFrame')
    const { rerender, unmount } = render(<FleetGraph knights={[]} events={[]} connected />)
    expect(raf).not.toHaveBeenCalled()
    rerender(<FleetGraph knights={fleet('a')} events={[]} connected />)
    expect(raf).toHaveBeenCalledTimes(1)
    rerender(<FleetGraph knights={fleet('a')} events={[taskEvent('a')]} connected />)
    expect(raf).toHaveBeenCalledTimes(1)
    rerender(<FleetGraph knights={fleet('a', 'b')} events={[]} connected />)
    expect(raf).toHaveBeenCalledTimes(2)
    expect(caf).toHaveBeenCalled()
    unmount()
  })
})

describe('buildEdges details', () => {
  const names = ['galahad', 'kay']
  const tim = (edges: ReturnType<typeof buildEdges>, n: string) => edges.find((e) => e.source === 'tim' && e.target === n)!
  const result = (knight: string, from = ''): NatsEvent => ({
    type: 'result', subject: 'fleet-a.results.t1', data: { knight, from, task_id: 't1' },
    timestamp: '2026-06-10T12:00:00Z', live: true,
  })

  it('draws faint animated-off base edges with ids', () => {
    const edges = buildEdges(names, [])
    expect(edges).toHaveLength(2)
    expect(edges[0]).toMatchObject({
      id: 'tim-galahad', source: 'tim', target: 'galahad', animated: false,
      style: { stroke: '#334155', strokeWidth: 1 },
    })
  })

  it('styles a single message without a label', () => {
    const e = tim(buildEdges(names, [taskEvent('galahad')]), 'galahad')
    expect(e.animated).toBe(true)
    expect(e.label).toBeUndefined()
    expect(e.style).toEqual({ stroke: '#eab308', strokeWidth: 1.6 })
    expect(e.labelStyle).toEqual({ fill: '#9ca3af', fontSize: 10 })
    expect(e.labelBgStyle).toEqual({ fill: '#0f172a', fillOpacity: 0.8 })
    expect(e.labelBgPadding).toEqual([4, 2])
    expect(e.id).toBe('tim-galahad')
  })

  it('scales intensity with count and caps at five', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => taskEvent('galahad', '', `t${i}`))
    const two = tim(buildEdges(names, many(2)), 'galahad')
    expect(two.label).toBe('2')
    expect(two.style).toEqual({ stroke: '#eab308', strokeWidth: 2.2 })
    const five = tim(buildEdges(names, many(5)), 'galahad')
    expect(five.style).toEqual({ stroke: '#ef4444', strokeWidth: 4 })
    const nine = tim(buildEdges(names, many(9)), 'galahad')
    expect(nine.style).toEqual({ stroke: '#ef4444', strokeWidth: 4 })
    expect(nine.label).toBe('9')
  })

  it('only looks at the 50 newest events', () => {
    const evs = Array.from({ length: 60 }, (_, i) => taskEvent('galahad', '', `t${i}`))
    expect(tim(buildEdges(names, evs), 'galahad').label).toBe('50')
  })

  it('reads results as flowing from the knight to Tim', () => {
    const edges = buildEdges(names, [result('galahad')])
    expect(edges).toHaveLength(2)
    expect(tim(edges, 'galahad').animated).toBe(true)
  })

  it('merges opposite directions into the same edge', () => {
    const edges = buildEdges(names, [taskEvent('galahad', 'kay'), taskEvent('kay', 'galahad')])
    expect(edges.filter((e) => e.id.includes('->'))).toHaveLength(1)
  })

  it('does not merge a new edge into an unrelated edge that merely starts at its target', () => {
    const edges = buildEdges(['galahad', 'kay', 'bors'], [taskEvent('kay', 'galahad'), taskEvent('galahad', 'bors')], new Map([['galahad', 'galahad'], ['kay', 'kay'], ['bors', 'bors']]))
    expect(edges.filter((e) => e.id.includes('->')).map((e) => e.id).sort()).toEqual(['bors->galahad', 'galahad->kay'])
  })

  it('merges a reverse result from the second knight into the existing edge', () => {
    const edges = buildEdges(names, [taskEvent('kay', 'galahad'), result('galahad', 'kay')])
    expect(edges.filter((e) => e.id.includes('->')).map((e) => e.id)).toEqual(['galahad->kay'])
  })

  it('creates a knight-to-knight edge with an arrow id for a task and a result', () => {
    const t = buildEdges(names, [taskEvent('kay', 'galahad')])
    expect(t.find((e) => e.id === 'galahad->kay')).toBeDefined()
    const r = buildEdges(names, [result('kay', 'galahad')])
    expect(r.find((e) => e.id === 'kay->galahad')).toBeDefined()
  })

  it('counts separately for different pairs', () => {
    const edges = buildEdges(names, [taskEvent('galahad', 'kay', 't1'), taskEvent('galahad', 'kay', 't2'), taskEvent('galahad')])
    expect(edges.find((e) => e.id === 'kay->galahad')?.label).toBe('2')
    expect(tim(edges, 'galahad').label).toBeUndefined()
  })

  it('uses the domain map to resolve the sender', () => {
    const edges = buildEdges(['a', 'b'], [taskEvent('dom-b', 'dom-a')], new Map([['dom-a', 'a'], ['dom-b', 'b']]))
    expect(edges.find((e) => e.id === 'a->b')).toBeDefined()
  })

  it('skips events with no knight', () => {
    const ev: NatsEvent = { type: 'task', subject: 'x', data: {}, timestamp: '2026-06-10T12:00:00Z', live: true }
    const edges = buildEdges(names, [ev])
    expect(edges.every((e) => e.animated === false)).toBe(true)
  })

  it('skips pairs whose source or target is unknown', () => {
    const edges = buildEdges(names, [taskEvent('galahad', 'ghost'), taskEvent('ghost')])
    expect(edges.find((e) => e.source === 'ghost' || e.target === 'ghost')).toBeUndefined()
    expect(edges.every((e) => e.id === 'tim-galahad' || e.id === 'tim-kay')).toBe(true)
  })
})

describe('FleetGraph mutants: props, timers and live updates', () => {
  const edgeIds = () => (rf.props!.edges as { id: string }[]).map((e) => e.id).sort()
  const resultFor = (knight: string, taskId: string): NatsEvent => ({
    type: 'result', subject: `fleet-a.results.${taskId}`, data: { knight, task_id: taskId },
    timestamp: '2026-06-10T12:00:00Z', live: true,
  })
  afterEach(() => { vi.useRealTimers(); rf.fitView = undefined; rf.props = null })

  it('passes fit-view padding and hides the attribution', () => {
    render(<FleetGraph knights={fleet('galahad')} events={[]} connected />)
    expect(rf.props!.fitViewOptions).toEqual({ padding: 0.2 })
    expect(rf.props!.proOptions).toEqual({ hideAttribution: true })
  })

  it('fits the view with padding through the instance given at init', () => {
    const fitView = vi.fn()
    rf.fitView = fitView
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => { cb(0); return 1 })
    render(<FleetGraph knights={fleet('galahad')} events={[]} connected />)
    expect(fitView).toHaveBeenCalledWith({ padding: 0.2 })
  })

  it('makes the hub and the knights draggable', async () => {
    const { container } = render(<FleetGraph knights={fleet('galahad')} events={[]} connected />)
    await waitFor(() => expect(container.querySelector('.react-flow__node-knight')).not.toBeNull())
    expect(container.querySelector('.react-flow__node-hub')!.classList.contains('draggable')).toBe(true)
    expect(container.querySelector('.react-flow__node-knight')!.classList.contains('draggable')).toBe(true)
  })

  it('shows an unreported status as offline and dims the node', async () => {
    const { container } = render(<FleetGraph knights={fleet('galahad')} events={[]} connected />)
    await waitFor(() => expect(container.querySelector('.react-flow__node-knight')).not.toBeNull())
    const wrapper = container.querySelector('.react-flow__node-knight > div') as HTMLElement
    expect(wrapper.style.filter).toBe('grayscale(0.6) opacity(0.5)')
  })

  it('publishes edges only after the 300ms debounce', () => {
    vi.useFakeTimers()
    render(<FleetGraph knights={fleet('galahad', 'kay')} events={[]} connected />)
    expect(rf.props!.edges).toEqual([])
    act(() => { vi.advanceTimersByTime(299) })
    expect(rf.props!.edges).toEqual([])
    act(() => { vi.advanceTimersByTime(1) })
    expect(edgeIds()).toEqual(['tim-galahad', 'tim-kay'])
  })

  it('drops edges of a knight that left the fleet before the rebuild', () => {
    vi.useFakeTimers()
    const { rerender } = render(<FleetGraph knights={fleet('galahad', 'kay')} events={[]} connected />)
    act(() => { vi.advanceTimersByTime(300) })
    expect(edgeIds()).toEqual(['tim-galahad', 'tim-kay'])
    rerender(<FleetGraph knights={fleet('galahad')} events={[]} connected />)
    expect(edgeIds()).toEqual(['tim-galahad'])
  })

  it('keeps an edge only when both endpoints are nodes', () => {
    vi.useFakeTimers()
    const { rerender } = render(<FleetGraph knights={fleet('galahad', 'kay')} events={[taskEvent('kay', 'galahad')]} connected />)
    act(() => { vi.advanceTimersByTime(300) })
    expect(edgeIds()).toContain('galahad->kay')
    rerender(<FleetGraph knights={fleet('galahad')} events={[taskEvent('kay', 'galahad')]} connected />)
    expect(edgeIds()).toEqual(['tim-galahad'])
  })

  it('uses the latest onKnightClick handler', async () => {
    const first = vi.fn()
    const second = vi.fn()
    const { container, rerender } = render(<FleetGraph knights={fleet('galahad')} events={[]} connected onKnightClick={first} />)
    await waitFor(() => expect(container.querySelector('.react-flow__node-knight')).not.toBeNull())
    rerender(<FleetGraph knights={fleet('galahad')} events={[]} connected onKnightClick={second} />)
    fireEvent.click(container.querySelector('.react-flow__node-knight')!)
    expect(second).toHaveBeenCalledWith('galahad')
    expect(first).not.toHaveBeenCalled()
  })

  it('keeps a knight at its place when the fleet grows', async () => {
    const at = (c: HTMLElement) => (c.querySelector('.react-flow__node[data-id="b"]') as HTMLElement).style.transform
    const { container, rerender } = render(<FleetGraph knights={fleet('a', 'b')} events={[]} connected />)
    await waitFor(() => expect(container.querySelectorAll('.react-flow__node-knight')).toHaveLength(2))
    const before = at(container)
    rerender(<FleetGraph knights={fleet('a', 'b', 'c')} events={[]} connected />)
    await waitFor(() => expect(container.querySelectorAll('.react-flow__node-knight')).toHaveLength(3))
    expect(at(container)).toBe(before)
  })

  it('updates the hub and the knights when props change after mount', async () => {
    const { container, rerender } = render(
      <FleetGraph knights={fleet('galahad')} events={[]} connected knightStatuses={{ galahad: 'online' }} />,
    )
    expect(await screen.findByText('online')).toBeInTheDocument()
    rerender(<FleetGraph knights={fleet('galahad')} events={[]} connected={false} knightStatuses={{ galahad: 'online' }} />)
    await waitFor(() => {
      const el = container.querySelector<HTMLElement>('.react-flow__node-hub [style*="border"]')
      expect(el?.style.border).toContain('rgb(239, 68, 68)')
    })
    rerender(<FleetGraph knights={fleet('galahad')} events={[taskEvent('galahad', '', 't1')]} connected={false} knightStatuses={{ galahad: 'online' }} />)
    expect(await screen.findByText('busy')).toBeInTheDocument()
    expect(screen.getByText('1 msgs')).toBeInTheDocument()
    rerender(<FleetGraph knights={fleet('galahad')} events={[taskEvent('galahad', '', 't1')]} connected={false} knightStatuses={{ galahad: 'degraded' }} />)
    expect(await screen.findByText('degraded')).toBeInTheDocument()
  })

  it('re-reads domains when a knight changes domain but keeps its name', async () => {
    const fleetOf = (domain: string) => [{ name: 'rt-ui', domain, status: 'online' }] as unknown as Knight[]
    const statuses = { 'rt-ui': 'online' }
    const { rerender } = render(<FleetGraph knights={fleetOf('ui')} events={[taskEvent('web', '', 't1')]} connected knightStatuses={statuses} />)
    expect(await screen.findByText('online')).toBeInTheDocument()
    rerender(<FleetGraph knights={fleetOf('web')} events={[taskEvent('web', '', 't1')]} connected knightStatuses={statuses} />)
    expect(await screen.findByText('busy')).toBeInTheDocument()
  })

  it('ignores a result that names a knight outside the fleet', async () => {
    render(<FleetGraph knights={fleet('galahad')} events={[resultFor('ghost', 't9')]} connected knightStatuses={{ galahad: 'online' }} />)
    expect(await screen.findByText('online')).toBeInTheDocument()
  })

  it('tracks a task by the id in its payload, and by the subject id when the payload has none', async () => {
    const payloadId: NatsEvent = { ...taskEvent('galahad', '', 'subj'), data: { task_id: 'payload' } }
    const done = render(
      <FleetGraph knights={fleet('galahad')} events={[payloadId, resultFor('galahad', 'payload')]} connected knightStatuses={{ galahad: 'online' }} />,
    )
    expect(await screen.findByText('1 tasks')).toBeInTheDocument()
    expect(screen.queryByText('busy')).toBeNull()
    done.unmount()
    const noPayloadId: NatsEvent = { ...taskEvent('galahad', '', 'subj'), data: {} }
    render(<FleetGraph knights={fleet('galahad')} events={[noPayloadId]} connected knightStatuses={{ galahad: 'online' }} />)
    expect(await screen.findByText('busy')).toBeInTheDocument()
  })

  it('does not mark busy for a task with no id anywhere', async () => {
    const anon: NatsEvent = { type: 'task', subject: 'fleet-a.tasks.galahad', data: {}, timestamp: '2026-06-10T12:00:00Z', live: true }
    render(<FleetGraph knights={fleet('galahad')} events={[anon]} connected knightStatuses={{ galahad: 'online' }} />)
    expect(await screen.findByText('1 tasks')).toBeInTheDocument()
    expect(screen.queryByText('busy')).toBeNull()
  })
})

describe('buildEdges with domain-mapped unknown knights', () => {
  const dom = new Map([['galahad', 'galahad'], ['x', 'phantom'], ['p', 'phantom']])
  it('skips an edge whose sender maps to a knight that is not a node', () => {
    const edges = buildEdges(['galahad'], [taskEvent('galahad', 'x')], dom)
    expect(edges.map((e) => e.id)).toEqual(['tim-galahad'])
  })
  it('skips an edge whose target maps to a knight that is not a node', () => {
    const edges = buildEdges(['galahad'], [taskEvent('p', '')], dom)
    expect(edges.map((e) => e.id)).toEqual(['tim-galahad'])
  })
})
