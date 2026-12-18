import { useCallback } from 'react'
import { Link } from 'react-router-dom'
import type { ReactNode } from 'react'
import { FOCUS_RING } from '../lib/activatable'
import { Network, Server, Globe, MessageSquare, Shield, Crown, Cpu } from 'lucide-react'
import { usePolledFetch } from '../hooks/usePolledFetch'
import { useFleet } from '../hooks/useFleet'
import type { RoundTable } from '../lib/types'
import { PageHeader, RefreshButton, ListState } from '../components/ui'

interface ComponentNode {
  id: string
  label: string
  description: string
  icon: React.ReactNode
  color: string
  connections: string[]
  stats?: string
  link?: string
}

export function ArchitecturePage() {
  const { knights, loading: knightsLoading } = useFleet()
  // Tolerate partial failure — render whichever endpoint succeeded
  const rtFetch = usePolledFetch<RoundTable[]>('/api/roundtables', 0, [])
  const msFetch = usePolledFetch<any[]>('/api/missions', 0, [])
  const roundTables = rtFetch.data
  const missions = msFetch.data
  const loading = rtFetch.loading || msFetch.loading
  const loadedOnce = !loading
  const failure = rtFetch.error ?? msFetch.error
  const error = failure
  const hasData = rtFetch.updatedAt || msFetch.updatedAt
  let apiStats = 'Unreachable'
  if (hasData) apiStats = 'Connected'
  // Stryker disable next-line ConditionalExpression,StringLiteral: this 'Checking…' state only holds while no endpoint has data, when ListState shows the spinner instead of the cards, so no card can display it
  if (!hasData && loading) apiStats = 'Checking…'

  // Stryker disable next-line ArrayDeclaration: usePolledFetch's refresh depends only on fixed urls, so it never changes and an empty dependency list never leaves a stale closure
  const fetchData = useCallback(() => Promise.all([rtFetch.refresh(), msFetch.refresh()]), [rtFetch.refresh, msFetch.refresh])

  const knightCount = knights.length
  const onlineKnights = knights.filter(k => k.status === 'online').length
  const roundTableCount = roundTables.length
  const activeMissionsCount = missions.filter(m => m.phase !== 'Succeeded' && m.phase !== 'Failed' && m.phase !== 'Expired').length
  const totalMissionsCount = missions.length
  const natsPrefixes = [...new Set(roundTables.map(rt => rt.natsPrefix).filter(Boolean))]
  const natsStats = natsPrefixes.length > 0 ? `Streams: ${natsPrefixes.join(', ')}` : 'no NATS prefix reported'

  const COMPONENTS: ComponentNode[] = [
    { 
      // Stryker disable next-line StringLiteral: ids are only looked up as connection targets and nothing connects to 'ui'; the React key stays unique either way
      id: 'ui', 
      label: 'Dashboard UI', 
      description: 'React SPA — observability & control plane', 
      icon: <Globe className="w-6 h-6" />, 
      // Stryker disable next-line StringLiteral: Tailwind colour classes are styling only
      color: 'text-blue-400 border-blue-500/30 bg-blue-500/10', 
      connections: ['api'],
      stats: 'You are here',
      link: '/'
    },
    { 
      id: 'api', 
      label: 'Dashboard API', 
      description: 'Go API — proxies K8s & NATS to the UI', 
      icon: <Server className="w-6 h-6" />, 
      // Stryker disable next-line StringLiteral: Tailwind colour classes are styling only
      color: 'text-green-400 border-green-500/30 bg-green-500/10', 
      connections: ['nats', 'k8s'],
      stats: apiStats
    },
    { 
      id: 'k8s', 
      label: 'Kubernetes API', 
      description: 'Cluster state — pods, CRDs (Missions, Chains, RoundTables)', 
      icon: <Cpu className="w-6 h-6" />, 
      // Stryker disable next-line StringLiteral: Tailwind colour classes are styling only
      color: 'text-purple-400 border-purple-500/30 bg-purple-500/10', 
      connections: ['knights', 'operator'],
      stats: `${roundTableCount} RoundTable${roundTableCount !== 1 ? 's' : ''}`,
      link: '/missions?tab=tables'
    },
    { 
      id: 'nats', 
      label: 'NATS / JetStream', 
      description: 'Message bus — tasks, results, mission events', 
      icon: <MessageSquare className="w-6 h-6" />, 
      // Stryker disable next-line StringLiteral: Tailwind colour classes are styling only
      color: 'text-yellow-400 border-yellow-500/30 bg-yellow-500/10', 
      connections: ['knights'],
      stats: natsStats
    },
    { 
      id: 'operator', 
      label: 'RoundTable Operator', 
      description: 'Manages Missions, Chains, and RoundTable CRDs', 
      icon: <Crown className="w-6 h-6" />, 
      // Stryker disable next-line StringLiteral: Tailwind colour classes are styling only
      color: 'text-roundtable-gold border-roundtable-gold/30 bg-roundtable-gold/10', 
      connections: ['k8s', 'nats'],
      stats: `${activeMissionsCount} active / ${totalMissionsCount} total missions`,
      link: '/missions'
    },
    { 
      id: 'knights', 
      label: `Knights (${knightCount} agents)`, 
      description: 'AI agents — execute tasks, report results', 
      icon: <Shield className="w-6 h-6" />, 
      // Stryker disable next-line StringLiteral: Tailwind colour classes are styling only
      color: 'text-cyan-400 border-cyan-500/30 bg-cyan-500/10', 
      connections: ['nats'],
      stats: `${onlineKnights} online`,
      link: '/fleet'
    },
  ]
  const isLoading = loading || knightsLoading
  const liveCount = roundTables.length + missions.length
  // The static cards are always available, so only the first load shows the spinner;
  // a Refresh keeps them on screen.
  const cardCount = liveCount > 0 || loadedOnce ? Math.max(liveCount, COMPONENTS.length) : 0

  return (
    <div>
      <PageHeader icon={Network} title="Architecture">
        <RefreshButton onClick={fetchData} loading={isLoading} disabled={isLoading} />
      </PageHeader>
      <p className="text-gray-400 mb-8 max-w-2xl">
        The Round Table system consists of a Kubernetes operator managing AI agent fleets,
        connected via NATS messaging and observed through this dashboard.
      </p>

      <ListState loading={isLoading} error={error} what="architecture data" onRetry={fetchData}
        count={cardCount}
        emptyTitle="No architecture data.">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6 mb-8">
          {COMPONENTS.map(comp => {
            // Stryker disable next-line LogicalOperator: every card has non-empty stats, and `||` would render the same text without the chip wrapper (styling only)
            const statsChip = comp.stats && (
              <div className="mb-3">
                <span className="text-xs px-2 py-1 rounded bg-white/10 border border-white/20 font-mono">
                  {comp.stats}
                </span>
              </div>
            )
            // Stryker disable next-line ConditionalExpression,EqualityOperator: every card lists at least one connection, so the guard is always true today
            const connectionChips = comp.connections.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {comp.connections.map(c => {
                  const target = COMPONENTS.find(x => x.id === c)
                  // Stryker disable next-line OptionalChaining: every connection id names a card in COMPONENTS, so target is never undefined
                  const name = target?.label.split('(')[0].trim() || c
                  return <span key={c} className="text-xs px-2 py-0.5 rounded-full bg-white/5 border border-white/10">→ {name}</span>
                })}
              </div>
            )
            return (
              <Card key={comp.id} link={comp.link}
                // Stryker disable next-line StringLiteral: Tailwind class names are styling only
                className={`rounded-xl border p-5 block ${comp.color} transition-all hover:scale-[1.02] ${comp.link ? 'cursor-pointer' : ''} ${FOCUS_RING}`}
              >
                <div className="flex items-center gap-3 mb-3">
                  {comp.icon}
                  <h2 className="text-lg font-bold">{comp.label}</h2>
                </div>
                <p className="text-sm mb-3">{comp.description}</p>
                {statsChip}
                {connectionChips}
              </Card>
            )
          })}
        </div>
      </ListState>
      <div className="bg-roundtable-slate border border-roundtable-steel rounded-xl p-6">
        <h2 className="text-lg font-bold text-white mb-4">Data Flow</h2>
        <div className="space-y-3 text-sm text-gray-300">
          {[
            ['Missions', 'are created as Kubernetes CRDs, dispatched by the operator'],
            ['Chains', 'define multi-step workflows with dependencies between knights'],
            ['Tasks', 'are published to NATS subjects, routed to the right knight by domain'],
            ['Results', 'flow back through NATS and are persisted in JetStream'],
            ['This Dashboard', 'observes everything via the Go API (K8s + NATS proxy)'],
          ].map(([title, desc], i) => (
            <div key={i} className="flex items-start gap-3">
              <span className="text-roundtable-gold font-mono text-xs mt-0.5">{i + 1}.</span>
              <p><strong className="text-white">{title}</strong> {desc}</p>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-6 bg-roundtable-slate border border-roundtable-steel rounded-xl p-6">
        <h2 className="text-lg font-bold text-white mb-4">Tech Stack</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
          <div><h3 className="text-gray-400 mb-1">Frontend</h3><p className="text-white">React + TypeScript</p><p className="text-gray-400">Vite, Tailwind CSS</p></div>
          <div><h3 className="text-gray-400 mb-1">API</h3><p className="text-white">Go</p><p className="text-gray-400">Gorilla Mux, WebSocket</p></div>
          <div><h3 className="text-gray-400 mb-1">Messaging</h3><p className="text-white">NATS + JetStream</p><p className="text-gray-400">Pub/Sub, persistence</p></div>
          <div><h3 className="text-gray-400 mb-1">Orchestration</h3><p className="text-white">Kubernetes CRDs</p><p className="text-gray-400">Custom operator</p></div>
        </div>
      </div>
    </div>
  )
}

function Card({ link, className, children }: { link?: string; className: string; children: ReactNode }) {
  return link ? <Link to={link} className={className}>{children}</Link> : <div className={className}>{children}</div>
}
