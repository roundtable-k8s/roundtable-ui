import { DeadLetterTrends } from '../components/HistoryTrends'
import { GlanceStrip } from '../components/GlanceStrip'
import { CHAIN_LIST_LIMIT, truncationNote } from '../lib/chainTotal'
import { useState, useEffect, useMemo, useRef } from 'react'
import { Crown, Activity, DollarSign, Zap, AlertTriangle, Link2, ArrowRight, TrendingUp, Calendar, ChevronDown, ChevronRight, Loader, Download } from 'lucide-react'
import { Link } from 'react-router-dom'
import { eventInTable } from '../lib/tables'
import { useTableFilter } from '../hooks/useTableFilter'
import { inTable, withTable } from '../lib/tables'
import { useFleet } from '../hooks/useFleet'
import { useSessionStats } from '../hooks/useSessionStats'
import { usePolledFetch } from '../hooks/usePolledFetch'
import { useWebSocket, eventKey } from '../hooks/useWebSocket'
import { useRunning } from '../hooks/useRunning'
import { countByStatus } from '../lib/running'
import { getKnightConfig, domainIndex } from '../lib/knights'
import { parseEvent, eventListKeys, uniqueKeys } from '../lib/events'
import { PageHeader, StatCard, PhaseBadge, ProgressBar, EmptyState, ErrorBanner, Spinner } from '../components/ui'
import { FirstRun } from '../components/FirstRun'
import { formatCost, formatDay, formatTimestampOrDate, until } from '../lib/format'
import { costByChain } from '../lib/chainCost'
import { CostTag } from '../components/CostTag'
import { costPanelCsv, bufferCoverage } from '../lib/cost'
import { toCsv } from '../lib/csv'

import { UsageTrends } from '../components/UsageTrends'
import { useUrlParams } from '../hooks/useUrlParams'
import { CostDetailsPanel } from '../components/CostDetailsPanel'
import { buildCostEntries, buildCostPanelData } from '../lib/dashboardCost'
import type { Chain } from '../lib/types'

export const SESSION_COST_REFRESH_MS = 2000

export const DASHBOARD_CHAINS_URL = `/api/chains?limit=${CHAIN_LIST_LIMIT}`

const FLEET_PANEL_MAX = 12

export function DashboardPage() {
  // The cost panel's open state lives in the URL, so /?costs=1 (and the old /costs) opens it.
  const [{ costs }, setUrl] = useUrlParams({ costs: '0' }, { costs: ['0', '1'] })
  const { table } = useTableFilter()
  const { knights, loading: fleetLoading, error: fleetError } = useFleet()
  const { events: allEvents, connected } = useWebSocket()
  const events = useMemo(() => allEvents.filter((e) => eventInTable(table, e)), [allEvents, table])
  const runningAll = useRunning()
  const running = useMemo(
    () => ({ ...runningAll, tasks: new Map([...runningAll.tasks].filter(([, t]) => inTable(table, t.table))) }),
    [runningAll, table],
  )
  // The list is paginated (default 100, #275); ask for the maximum so no
  // chain is dropped. Items are slim, which is all this panel needs. Loaded once per table.
  const chainList = usePolledFetch<{ items: Chain[] | null; total: number | null } | null>(
    withTable(DASHBOARD_CHAINS_URL, table), 0, null, { withTotal: true })
  const chains = useMemo(() => chainList.data?.items ?? [], [chainList.data])
  const chainTotal = chainList.data?.total ?? null
  // keep any stale chains; just say the refresh failed
  const chainsError = chainList.error
  const chainsLoading = chainList.loading
  // Cumulative session cost per knight, from session introspection; knights without session stats are omitted.
  const { stats: sessionStats, load: loadSessionStats } = useSessionStats()
  const sessionCosts = useMemo(() => {
    const perKnight: Record<string, number> = {}
    for (const [n, st] of Object.entries(sessionStats)) if (st.session?.cost) perKnight[n] = st.session.cost
    return { perKnight }
  }, [sessionStats])
  const costExpanded = costs === '1'
  const [timeRange, setTimeRange] = useState<'day' | 'week' | 'month'>('week')

  // Fetch cumulative session costs for every listed knight that has not been
  // asked yet, so knights that appear later (scale-up, new table) are counted.
  const sessionCostsRequested = useRef<Set<string>>(new Set())
  useEffect(() => {
    const fresh = knights.map((k) => k.name).filter((n) => !sessionCostsRequested.current.has(n))
    // Stryker disable next-line ConditionalExpression: forcing the check false only calls loadSessionStats([]), which fetches nothing
    if (fresh.length === 0) return
    fresh.forEach((n) => sessionCostsRequested.current.add(n))
    void loadSessionStats(fresh)
  }, [knights, loadSessionStats])

  // Session cost is cumulative and only fetched at load, so tasks finishing
  // while the dashboard is open would go uncounted for knights that have
  // session stats (live costs only backfill knights without them). When a
  // live result arrives for such a knight, re-fetch just that knight's session
  // cost, debounced so a burst of results coalesces into one fetch per knight.
  const sessionKnightsRef = useRef<Set<string>>(new Set())
  const fleetDomains = useMemo(() => domainIndex(knights), [knights])
  const fleetNames = useMemo(() => new Set(knights.map((k) => k.name)), [knights])
  // Only knights in the current fleet list (the selected table) count.
  const listedSessionCosts = useMemo(
    () => Object.fromEntries(Object.entries(sessionCosts.perKnight).filter(([n]) => fleetNames.has(n))),
    [sessionCosts, fleetNames],
  )
  sessionKnightsRef.current = new Set(Object.keys(listedSessionCosts))
  const seenResults = useRef<Set<string>>(new Set())
  const pendingRefresh = useRef<Set<string>>(new Set())
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    for (const e of events) {
      if (e.type !== 'result' || !e.live) continue
      const key = eventKey(e)
      if (seenResults.current.has(key)) continue
      seenResults.current.add(key)
      const { knight } = parseEvent(e)
      if (knight && sessionKnightsRef.current.has(knight)) pendingRefresh.current.add(knight)
    }
    if (pendingRefresh.current.size === 0 || refreshTimer.current) return
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = null
      const names = [...pendingRefresh.current]
      pendingRefresh.current.clear()
      void loadSessionStats(names)
    }, SESSION_COST_REFRESH_MS)
  }, [events, loadSessionStats])
  // Stryker disable next-line ConditionalExpression,ArrayDeclaration: clearTimeout(null) does nothing, and the effect has no changing inputs, so a different deps list behaves the same
  useEffect(() => () => { if (refreshTimer.current) clearTimeout(refreshTimer.current) }, [])

  const stats = useMemo(() => {
    let totalCost = 0
    let totalTasks = 0
    let totalResults = 0
    let failures = 0
    const knightCosts: Record<string, number> = {}

    for (const e of events) {
      if (e.type === 'task') totalTasks++
      if (e.type !== 'result') continue
      totalResults++

      const { knight, data } = parseEvent(e)

      if (data.success === false) failures++
      const cost = typeof data.cost === 'number' ? data.cost : 0
      // Stryker disable next-line AssignmentOperator: this total is never read; mergedTotal is the figure shown
      totalCost += cost

      if (knight) knightCosts[knight] = (knightCosts[knight] || 0) + cost
    }

    // Session introspection cost is cumulative and already includes any task
    // that also arrived as a live result event — adding both double-counts.
    // Session cost is authoritative per knight; live WS costs only fill in
    // for knights that didn't report session stats.
    const mergedCosts: Record<string, number> = { ...listedSessionCosts }
    let mergedTotal = Object.values(mergedCosts).reduce((a, b) => a + b, 0)
    for (const [name, cost] of Object.entries(knightCosts)) {
      if (!(name in mergedCosts)) {
        mergedCosts[name] = cost
        mergedTotal += cost
      }
    }

    const topKnights = Object.entries(mergedCosts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)

    return { totalCost: mergedTotal, totalTasks, totalResults, failures, topKnights }
  }, [events, listedSessionCosts])

  // Cost breakdown data for collapsible panel
  const costEntries = useMemo(() => buildCostEntries(events), [events])

  // The task events are a ring buffer of the most recent events, not a
  // dated history, so say what span they cover instead of naming a period (#661).
  const eventsCoverage = useMemo(() => bufferCoverage(events), [events])

  const chainsNote = truncationNote(chains.length, chainTotal)

  // Cost by chain: run copies of one template share a row (#515).
  const chainCostRows = useMemo(() => {
    const days = timeRange === 'day' ? 1 : timeRange === 'week' ? 7 : 30
    return costByChain(chains, Date.now() - days * 24 * 60 * 60 * 1000)
  }, [chains, timeRange])
  // The panel's figures as a CSV file. Built from the same data the panel shows.
  function downloadCostCsv() {
    const csv = toCsv(costPanelCsv(buildCostPanelData(costEntries)))
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'roundtable-costs.csv'
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  const runningCounts = useMemo(() => countByStatus(running.tasks.values()), [running.tasks])
  const runningTotal = runningCounts.running + runningCounts.stale + runningCounts.lost
  const runningDetail = [
    runningCounts.stale > 0 ? `${runningCounts.stale} stale` : '',
    runningCounts.lost > 0 ? `${runningCounts.lost} lost` : '',
  ].filter(Boolean).join(' • ') || undefined

  const fleetPending = fleetLoading && knights.length === 0 && !fleetError
  const online = knights.filter(k => k.status === 'online').length
  const fleetTiles = [...knights].sort((x, y) => x.name.localeCompare(y.name)).slice(0, FLEET_PANEL_MAX)
  // Empty fleet from a successful request: explain how to create the first knight.
  const fleetFirstRun = !fleetLoading && !fleetError && knights.length === 0
  const runningChains = chains.filter(c => c.phase === 'Running' || c.phase === 'StepRunning')

  return (
    <div>
      <PageHeader
        icon={Crown}
        title="Command Center"
        subtitle={<>Fleet status at a glance • {connected ? '🟢 Live' : '🔴 Disconnected'}</>}
      />

      {(fleetError || chainsError) && (
        <div className="mb-6 space-y-2">
          {fleetError && <ErrorBanner>Failed to load fleet: {fleetError}</ErrorBanner>}
          {chainsError && <ErrorBanner>Failed to load chains: {chainsError}</ErrorBanner>}
        </div>
      )}
      {(fleetPending || (chainsLoading && !chainsError)) && (
        <div className="mb-6 flex items-center gap-2 text-sm text-gray-400" role="status">
          <Spinner size="sm" /> Loading…
        </div>
      )}

      <GlanceStrip knights={fleetError || (fleetLoading && knights.length === 0) ? null : knights} />

      {/* Top-level metrics */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-4 mb-8">
        <StatCard label="Knights Online" value={fleetPending ? '…' : `${online}/${knights.length}`} color="text-green-400" icon={<Zap className="w-5 h-5" />} />
        <Link to="/live" aria-label="Running tasks" className="block rounded-xl hover:ring-1 hover:ring-roundtable-gold/40">
          <StatCard
            label="Running Tasks"
            value={running.unavailable ? '—' : runningTotal}
            // Stryker disable next-line StringLiteral,ConditionalExpression,EqualityOperator: this line only picks the text colour class
            color={runningCounts.lost > 0 ? 'text-red-400' : runningCounts.stale > 0 ? 'text-yellow-400' : runningTotal > 0 ? 'text-blue-400' : 'text-gray-400'}
            icon={<Loader className="w-5 h-5" />}
            detail={runningDetail}
          />
        </Link>
        <StatCard label="Tasks Dispatched" value={stats.totalTasks} color="text-blue-400" icon={<Activity className="w-5 h-5" />} />
        <StatCard label="Completed" value={stats.totalResults} color="text-green-400" />
        <StatCard
          label="Failures"
          value={stats.failures}
          // Stryker disable next-line StringLiteral,ConditionalExpression,EqualityOperator: this line only picks the text colour class
          color={stats.failures > 0 ? 'text-red-400' : 'text-gray-400'}
          icon={stats.failures > 0 ? <AlertTriangle className="w-5 h-5" /> : undefined}
        />
        <StatCard label="Session Cost" value={formatCost(stats.totalCost)} color="text-roundtable-gold" icon={<DollarSign className="w-5 h-5" />} />
        <StatCard
          label="Active Chains"
          value={runningChains.length}
          // Stryker disable next-line StringLiteral,ConditionalExpression,EqualityOperator: this line only picks the text colour class
          color={runningChains.length > 0 ? 'text-blue-400' : 'text-gray-400'}
          icon={<Link2 className="w-5 h-5" />}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Fleet Overview */}
        <div className="bg-roundtable-slate border border-roundtable-steel rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-white">🏰 Fleet</h2>
            <Link to="/fleet" className="text-xs text-roundtable-gold hover:underline flex items-center gap-1">
              View all <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          {fleetTiles.length === 0 ? (
            fleetFirstRun ? <FirstRun /> : <EmptyState title="No knights found" sub="The fleet API returned no knights." />
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {fleetTiles.map(knight => {
                const cfg = getKnightConfig(knight.name)
                const isOnline = knight.status === 'online'
                return (
                  <div
                    key={knight.name}
                    // Stryker disable next-line StringLiteral: layout and background classes only
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg ${isOnline ? 'bg-green-500/5' : 'bg-gray-500/5'}`}
                  >
                    <span
                      // Stryker disable next-line StringLiteral: dot colour classes only
                      className={`w-2 h-2 rounded-full ${isOnline ? 'bg-green-500' : 'bg-gray-600'}`}
                    />
                    <span className="text-sm">{cfg.emoji}</span>
                    <span
                      // Stryker disable next-line StringLiteral: name colour classes only
                      className={`text-sm truncate ${isOnline ? 'text-gray-300' : 'text-gray-400'}`}
                    >{knight.name}</span>
                    <span
                      // Stryker disable next-line StringLiteral: state colour classes only
                      className={`ml-auto text-xs ${isOnline ? 'text-green-400' : 'text-gray-400'}`}
                    >{isOnline ? 'online' : 'offline'}</span>
                  </div>
                )
              })}
            </div>
          )}
          {knights.length > FLEET_PANEL_MAX && (
            <p className="mt-2 text-xs text-gray-400">+{knights.length - FLEET_PANEL_MAX} more — see View all</p>
          )}
        </div>

        {/* Top Spenders */}
        <div className="bg-roundtable-slate border border-roundtable-steel rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-white">💰 Cost by Knight</h2>
            <Link to="/sessions" className="text-xs text-roundtable-gold hover:underline flex items-center gap-1">
              Details <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          {stats.topKnights.length === 0 ? (
            <EmptyState title="No cost data yet" />
          ) : (
            <div className="space-y-3">
              {stats.topKnights.map(([name, cost]) => {
                const cfg = getKnightConfig(name)
                const maxCost = stats.topKnights[0]?.[1] || 1
                return (
                  <div key={name} className="flex items-center gap-3">
                    <span className="w-20 text-sm text-gray-300 truncate">{cfg.emoji} {name}</span>
                    <div className="flex-1">
                      <ProgressBar percent={(cost / maxCost) * 100} fillClass="bg-roundtable-gold/40" heightClass="h-4" />
                    </div>
                    <span className="text-sm text-roundtable-gold w-16 text-right">{formatCost(cost)}</span>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Chain Status */}
        <div className="bg-roundtable-slate border border-roundtable-steel rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-white">⛓️ Chains</h2>
            {chainsNote && (
              <span className="text-xs text-yellow-400" data-testid="chains-truncated">{chainsNote}</span>
            )}
            <Link to="/chains" className="text-xs text-roundtable-gold hover:underline flex items-center gap-1">
              View all <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          {chains.length === 0 ? (
            // A failed load is not "no chains": the error banner above says what went wrong.
            chainsError ? <p className="text-sm text-gray-400">Chains could not be loaded.</p> : <EmptyState title="No chains configured" />
          ) : (
            <div className="space-y-2">
              {chains.map(chain => (
                <div key={chain.name} className="flex items-center justify-between py-2 border-b border-roundtable-steel/30 last:border-0">
                  <span className="text-sm text-gray-300">{chain.name}</span>
                  <div className="flex items-center gap-2">
                    {chain.schedule && !chain.suspend && chain.nextScheduledAt && (
                      <span className="text-xs text-gray-400">next {until(chain.nextScheduledAt)}</span>
                    )}
                    <span className="text-xs text-gray-400">{(chain.steps || []).length} steps</span>
                    <PhaseBadge phase={chain.phase || 'Pending'} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Activity */}
        <div className="bg-roundtable-slate border border-roundtable-steel rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-white">📡 Recent Activity</h2>
            <Link to="/live?tab=flow" className="text-xs text-roundtable-gold hover:underline flex items-center gap-1">
              Live feed <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="space-y-1.5 max-h-64 overflow-y-auto">
            {(() => { const recent = events.slice(0, 10); const keys = eventListKeys(recent); return recent.map((e, i) => {
              const { knight, domain } = parseEvent(e, fleetDomains)
              const cfg = knight ? getKnightConfig(knight) : null
              return (
                <div key={keys[i]} className="flex items-center gap-2 text-xs py-1">
                  <span>{e.type === 'task' ? '📤' : '📥'}</span>
                  <span>{cfg?.emoji || '🤖'}</span>
                  <span className="text-gray-400 truncate flex-1">{knight || domain || e.type}</span>
                  <span className="text-gray-400">{formatTimestampOrDate(e.timestamp)}</span>
                </div>
              )
            }) })()}
            {events.length === 0 && (
              <EmptyState title="Waiting for activity..." />
            )}
          </div>
        </div>
      </div>

      <div className="mb-8"><DeadLetterTrends table={table || undefined} /></div>

      {/* Cost Details — collapsible */}
      <CostDetailsPanel
        entries={costEntries}
        chainRows={chainCostRows}
        timeRange={timeRange}
        onTimeRange={setTimeRange}
        expanded={costExpanded}
        onToggle={() => setUrl({ costs: costExpanded ? '0' : '1' })}
        onDownloadCsv={downloadCostCsv}
        eventsCoverage={eventsCoverage}
        chainsNote={chainsNote}
      >
        <UsageTrends />
      </CostDetailsPanel>
    </div>
  )
}
