import { useState, useMemo, useEffect, useRef } from 'react'
import { useUrlParams } from '../hooks/useUrlParams'
import { Link } from 'react-router-dom'
import { Zap, Crown, TreePine, DollarSign, TrendingUp, ShieldOff, Search } from 'lucide-react'
import { eventInTable, withTable } from '../lib/tables'
import { useTableFilter } from '../hooks/useTableFilter'
import { useFleet } from '../hooks/useFleet'
import { useKnightLoad, type KnightLoadMap } from '../hooks/useKnightLoad'
import type { Knight } from '../hooks/useFleet'
import { KnightCard } from '../components/KnightCard'
import { KnightDetailDrawer } from '../components/KnightDetailDrawer'
import { FirstRun } from '../components/FirstRun'
import { useWebSocket } from '../hooks/useWebSocket'
import { getKnightConfig, domainIndex } from '../lib/knights'
import { parseEvent, resultFailureReason, eventListKeys } from '../lib/events'
import { computeKnightActivity } from '../lib/knightActivity'
import { PageHeader, RefreshButton, StatCard, ErrorBanner, Spinner, Button, Tabs } from '../components/ui'
import { formatCost, formatTimestampOrDate } from '../lib/format'
import { useCards } from '../hooks/useCards'
import { SkillFilter } from '../components/SkillFilter'
import { isNotIsolated } from '../lib/isolation'
import { cardForKnight, cardSkillTags, matchesSkillFilter, type SkillFilter as SkillFilterValue } from '../lib/cards'
import { namespacedKey } from '../lib/keys'
import { useUsage } from '../hooks/useUsage'
import { successRates, usageWindow } from '../lib/usage'
import { PAGES } from '../lib/pages'
import { QueuesPage } from './Queues'

// Stryker disable next-line OptionalChaining,ArrayDeclaration: /fleet is always in PAGES, so the fallback is unreachable
const FLEET_TABS = PAGES.find((p) => p.path === '/fleet')?.tabs ?? []

/** Busy: pending + inFlight > 0; Idle: both 0. No counts for the knight: neither. */
function matchesLoad(loads: KnightLoadMap, k: Knight, want: string): boolean {
  const queue = loads.get(namespacedKey(k))
  if (!queue) return false
  const busy = queue.pending + queue.inFlight > 0
  return want === 'busy' ? busy : !busy
}

/** The knight's table for card lookup; undefined when unset or "none". */
const tableOf = (k: { table?: string }) => (k.table && k.table !== 'none' ? k.table : undefined)

const PAGE_SIZE = 60
const STATUS_OPTIONS = [
  ['online', 'Online'],
  ['starting', 'Starting'],
  ['offline', 'Offline'],
  ['scaled-to-zero', 'Scaled to zero'],
] as const
const LOAD_OPTIONS = [['busy', 'Busy'], ['idle', 'Idle']] as const
const SORT_OPTIONS = [['name', 'Name'], ['status', 'Status'], ['restarts', 'Restarts']] as const
type SortKey = (typeof SORT_OPTIONS)[number][0]
const FLEET_DEFAULTS = { q: '', status: '', load: '', sort: 'name', knight: '' }
const FLEET_ALLOWED = { load: LOAD_OPTIONS.map(([v]) => v), sort: SORT_OPTIONS.map(([v]) => v) }
const STATUS_RANK: Record<string, number> = { online: 0, busy: 1, starting: 2, 'scaled-to-zero': 3, offline: 4 }

export function FleetPage() {
  const { knights, loading, error, refresh } = useFleet()
  const noData = knights.length === 0 && (loading || !!error)
  const ph = loading ? '…' : '—'
  const { table } = useTableFilter()
  // Keep the selection as a key and derive the object from the latest poll so
  // the open drawer follows the live fleet entry.
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const selectedKnight = useMemo(
    () => (selectedKey ? knights.find((k) => namespacedKey(k) === selectedKey) ?? null : null),
    [knights, selectedKey],
  )
  // The selected knight vanished from the fleet: close the drawer.
  useEffect(() => {
    if (selectedKey && !loading && !selectedKnight) setSelectedKey(null)
  }, [selectedKey, selectedKnight, loading])
  const { events: allEvents } = useWebSocket()
  const events = useMemo(() => allEvents.filter((e) => eventInTable(table, e)), [allEvents, table])
  const { cards } = useCards()
  const loads = useKnightLoad()
  // Success rate per day per knight from the usage records (#765); no sparkline when usage is not available.
  // Stryker disable next-line ArithmeticOperator: usageDay is only a memo key that changes once an hour; any monotonic value works
  const usageDay = Math.floor(Date.now() / 3600000)
  // Stryker disable next-line ArrayDeclaration: the dependency list only avoids recomputing the window within the hour; same result
  const usageWin = useMemo(() => usageWindow(7, Date.now()), [usageDay]) // eslint-disable-line react-hooks/exhaustive-deps
  const usage = useUsage(usageWin, { table: table || undefined, groupBy: ['knight', 'status'] })
  const hasLoad = knights.some((k) => loads.has(namespacedKey(k)))
  const [{ q, status, load: loadParam, sort: sortValue, knight: knightParam }, setParams] = useUrlParams(FLEET_DEFAULTS, FLEET_ALLOWED)
  // Busy: queued or running work (#579); Idle: none. Knights without counts match neither.
  // Ignored while no knight has counts: the select is hidden then, so the filter could not be cleared (#594).
  const sort = sortValue as SortKey
  const loadFilter = hasLoad ? loadParam : ''
  const setParam = (key: keyof typeof FLEET_DEFAULTS, value: string) => setParams({ [key]: value })
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [skillFilter, setSkillFilter] = useState<SkillFilterValue>({})
  const [notIsolatedOnly, setNotIsolatedOnly] = useState(false)
  const skillTags = useMemo(() => cardSkillTags(cards.values()), [cards])
  const hasIsolation = knights.some((k) => k.isolation)
  const notIsolatedCount = knights.filter(isNotIsolated).length
  const visibleKnights = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const byName = (a: Knight, b: Knight) => a.name.localeCompare(b.name)
    const cmp = sort === 'status'
      ? (a: Knight, b: Knight) => (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9) || byName(a, b)
      : sort === 'restarts'
        ? (a: Knight, b: Knight) => b.restarts - a.restarts || byName(a, b)
        : byName
    return knights
      .filter((k) => !needle || k.name.toLowerCase().includes(needle))
      .filter((k) => !status || k.status === status)
      .filter((k) => !loadFilter || matchesLoad(loads, k, loadFilter))
      .filter((k) => matchesSkillFilter(cardForKnight(cards, k.name, tableOf(k)), skillFilter))
      .filter((k) => !notIsolatedOnly || isNotIsolated(k))
      .sort(cmp)
  }, [knights, cards, skillFilter, notIsolatedOnly, q, status, loadFilter, loads, sort])

  // A new filter or sort starts again from the first page.
  useEffect(() => { setLimit(PAGE_SIZE) }, [q, status, loadFilter, sort, skillFilter, notIsolatedOnly, table])

  // ?knight=<name>: open that knight's drawer once the fleet has it.
  const openedFor = useRef('')
  useEffect(() => {
    if (!knightParam) { openedFor.current = ''; return }
    if (openedFor.current === knightParam) return
    const k = knights.find((x) => x.name === knightParam && (!table || tableOf(x) === table))
    if (!k) return
    openedFor.current = knightParam
    setSelectedKey(namespacedKey(k))
  }, [knightParam, knights, table])
  const closeDrawer = () => {
    setSelectedKey(null)
    if (knightParam) setParam('knight', '')
  }

  const domains = useMemo(() => domainIndex(knights), [knights])
  const knightActivity = useMemo(() => computeKnightActivity(events, Date.now(), domains), [events, domains])

  // Aggregate costs from result events (#40)
  const costStats = useMemo(() => {
    let totalCost = 0
    let taskCount = 0
    const perKnight: Record<string, number> = {}

    for (const event of events) {
      if (event.type !== 'result') continue
      const { knight, data } = parseEvent(event)
      const cost = typeof data.cost === 'number' ? data.cost : 0
      if (cost > 0) {
        totalCost += cost
        taskCount++
        // Stryker disable next-line all: perKnight only feeds topSpender, which the page does not show
        if (knight) perKnight[knight] = (perKnight[knight] || 0) + cost
      }
    }
    // Stryker disable next-line all: topSpender is not shown by the page, so its sort has no visible effect
    const topSpender = Object.entries(perKnight).sort((a, b) => b[1] - a[1])[0]
    return { totalCost, taskCount, topSpender }
  }, [events])

  const online = knights.filter((k) => k.status === 'online').length
  const total = knights.length

  return (
    <div>
      <Tabs tabs={FLEET_TABS} label="Fleet views">
      {(tab) => tab === 'queues' ? <QueuesPage /> : (
      <>
      {/* Header */}
      <PageHeader
        icon={Crown}
        title="The Round Table"
        subtitle={`${online}/${total} knights seated • observing the realm`}
      >
        <Link to={withTable('/sessions', table)} className="inline-flex items-center gap-1 text-sm text-roundtable-gold hover:underline">
          <TreePine className="w-4 h-4" aria-hidden="true" /> Sessions
        </Link>
        <RefreshButton onClick={refresh} loading={loading} />
      </PageHeader>

      {/* Summary bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-4 mb-8">
        <StatCard
          label="Online"
          value={noData ? ph : online}
          total={noData ? undefined : total}
          color="text-green-400"
          icon={<Zap className="w-5 h-5" />}
        />
        <StatCard
          label="Offline"
          value={noData ? ph : knights.filter((k) => k.status === 'offline').length}
          total={noData ? undefined : total}
          color="text-red-400"
        />
        <StatCard
          label="Restarts"
          value={noData ? ph : knights.reduce((sum, k) => sum + k.restarts, 0)}
          color="text-yellow-400"
        />
        <StatCard
          label="Domains"
          value={noData ? ph : new Set(knights.map((k) => k.domain)).size}
          color="text-blue-400"
        />
        <StatCard
          label="Session Cost"
          value={noData ? ph : costStats.totalCost > 0 ? formatCost(costStats.totalCost) : '$0.00'}
          color="text-roundtable-gold"
          icon={<DollarSign className="w-5 h-5" />}
        />
        <StatCard
          label="Tasks"
          value={noData ? ph : costStats.taskCount}
          color="text-purple-400"
          icon={<TrendingUp className="w-5 h-5" />}
        />
      </div>

      {/* Error state */}
      {error && (
        <div className="mb-6">
          <ErrorBanner>
            <p>⚠️ {error}</p>
            <p className="text-red-300 text-sm mt-1">Check that the dashboard API is reachable and look at its pod logs.</p>
          </ErrorBanner>
        </div>
      )}

      {/* First run: the request succeeded and the fleet is empty */}
      {!loading && !error && knights.length === 0 && (
        <div className="mb-6">
          <FirstRun />
        </div>
      )}

      {/* Loading state */}
      {loading && (
        <div className="text-center py-20">
          <div className="flex justify-center mb-4">
            <Spinner />
          </div>
          <p className="text-gray-400">Summoning knights to the table...</p>
        </div>
      )}

      {/* Error War Room (#45) */}
      {(() => {
        const errors = events
          .filter(e => e.type === 'result' && parseEvent(e).data.success === false)
          .slice(0, 5)

        if (errors.length === 0) return null

        return (
          <div className="bg-red-900/10 border border-red-500/20 rounded-xl p-4 mb-6">
            <h2 className="text-sm font-medium text-red-400 mb-3">⚠️ Recent Failures ({errors.length})</h2>
            <div className="space-y-2">
              {(() => { const keys = eventListKeys(errors); return errors.map((e, i) => {
                const { knight, data } = parseEvent(e)
                const cfg = knight ? getKnightConfig(knight) : null
                return (
                  <div key={keys[i]} className="flex items-center gap-2 text-xs">
                    <span>{cfg?.emoji || '🤖'}</span>
                    <span className="text-gray-300 capitalize">{knight || 'unknown'}</span>
                    {/* Stryker disable next-line StringLiteral,ConditionalExpression,LogicalOperator: resultFailureReason is never null for a failed result, so the fallback is unreachable */}
                    <span className="text-red-400 truncate flex-1">{resultFailureReason(data) || 'Task failed'}</span>
                    <span className="text-gray-400 flex-shrink-0">{formatTimestampOrDate(e.timestamp)}</span>
                  </div>
                )
              }) })()}
            </div>
          </div>
        )
      })()}

      {/* Skill filter (#243): only when the API serves cards */}
      {!loading && cards.size > 0 && (
        <SkillFilter
          tags={skillTags}
          value={skillFilter}
          onChange={setSkillFilter}
          shown={visibleKnights.length}
          total={knights.length}
        />
      )}

      {/* Name, status and sort (#401) */}
      {!loading && (
        <div className="mb-4 flex flex-wrap items-center gap-2" role="search" aria-label="Filter knights by name and status">
          <div className="relative">
            <Search className="w-4 h-4 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Filter by name"
              value={q}
              onChange={(e) => setParam('q', e.target.value)}
              placeholder="Filter by name…"
              className="bg-roundtable-navy border border-roundtable-steel rounded-lg pl-8 pr-3 py-1.5 text-sm text-white placeholder-gray-400 focus:border-roundtable-gold/50 focus:outline-none w-56"
            />
          </div>
          <select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => setParam('status', e.target.value)}
            className="bg-roundtable-navy border border-roundtable-steel rounded-lg px-2 py-1.5 text-sm text-white"
          >
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
          {hasLoad && (
            <select
              aria-label="Filter by load"
              value={loadFilter}
              onChange={(e) => setParam('load', e.target.value)}
              className="bg-roundtable-navy border border-roundtable-steel rounded-lg px-2 py-1.5 text-sm text-white"
            >
              <option value="">All load</option>
              {LOAD_OPTIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
          )}
          <select
            aria-label="Sort by"
            value={sort}
            onChange={(e) => setParam('sort', e.target.value)}
            className="bg-roundtable-navy border border-roundtable-steel rounded-lg px-2 py-1.5 text-sm text-white"
          >
            {SORT_OPTIONS.map(([v, label]) => <option key={v} value={v}>Sort: {label}</option>)}
          </select>
          <span className="text-xs text-gray-400" data-testid="fleet-count">{visibleKnights.length}/{knights.length}</span>
        </div>
      )}

      {/* Isolation filter (#269): only when the API reports isolation */}
      {!loading && hasIsolation && (
        <div className="flex items-center gap-2 mb-4">
          {/* eslint-disable-next-line no-restricted-syntax -- a filter chip toggle (aria-pressed) */}
          <button
            type="button"
            aria-pressed={notIsolatedOnly}
            onClick={() => setNotIsolatedOnly((v) => !v)}
            // Stryker disable next-line all: class names only; the chip's state is tested through aria-pressed
            className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border transition-colors ${
              // Stryker disable next-line all: the colour classes only
              notIsolatedOnly
                // Stryker disable next-line all: the colour classes only
                ? 'bg-red-500/20 text-red-300 border-red-500/40'
                // Stryker disable next-line all: the colour classes only
                : notIsolatedCount > 0
                  // Stryker disable next-line all: the colour classes only
                  ? 'bg-roundtable-slate text-red-300 border-red-500/30 hover:border-red-500/50'
                  // Stryker disable next-line all: the colour classes only
                  : 'bg-roundtable-slate text-gray-400 border-roundtable-steel hover:border-roundtable-gold/30'
            }`}
          >
            <ShieldOff className="w-3.5 h-3.5" aria-hidden />
            Not isolated ({notIsolatedCount})
          </button>
        </div>
      )}

      {/* Knight grid; the hidden heading keeps the cards' h3 names in heading order. */}
      {!loading && <h2 className="sr-only">Knights</h2>}
      {!loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {visibleKnights.slice(0, limit).map((knight) => (
            <KnightCard
              key={knight.name}
              knight={knight}
              onClick={() => setSelectedKey(namespacedKey(knight))}
              activity={knightActivity[knight.name]}
              card={cardForKnight(cards, knight.name, tableOf(knight))}
              queue={loads.get(namespacedKey(knight))}
              successTrend={usage.data ? successRates(usage.data, usageWin, knight.name) : undefined}
              showTable={!table}
            />
          ))}
        </div>
      )}
      {!loading && visibleKnights.length > limit && (
        <div className="flex justify-center mt-4">
          <Button onClick={() => setLimit((n) => n + PAGE_SIZE)}>
            Show {PAGE_SIZE} more ({visibleKnights.length - limit} left)
          </Button>
        </div>
      )}
      {!loading && knights.length > 0 && visibleKnights.length === 0 && (
        <p className="text-center text-gray-400 text-sm py-10">
          {notIsolatedOnly || q || status || loadFilter ? 'No knight matches these filters.' : 'No knight has a skill matching this filter.'}
        </p>
      )}

      </>
      )}
      </Tabs>

      {/* Knight detail drawer */}
      <KnightDetailDrawer
        knight={selectedKnight}
        onClose={closeDrawer}
        card={selectedKnight ? cardForKnight(cards, selectedKnight.name, tableOf(selectedKnight)) : undefined}
      />
    </div>
  )
}
