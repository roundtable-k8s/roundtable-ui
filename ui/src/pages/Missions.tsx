import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { Target, Filter, Plus } from 'lucide-react'
import { useTableFilter } from '../hooks/useTableFilter'
import { useUrlParam } from '../hooks/useUrlParam'
import { useMissions } from '../hooks/useMissions'
import { MissionCard } from '../components/MissionCard'
import { MissionWizard } from './MissionWizard'
import { PageHeader, RefreshButton, StatCard, ListState, Button, PhaseBadge } from '../components/ui'
import { countLabel, formatCost } from '../lib/format'
import { Tabs } from '../components/ui'
import { RoundTablesPage } from './RoundTables'
import { MISSIONS_TABS } from '../lib/pages'

const PHASE_FILTERS = [
  'All',
  'Pending',
  'Provisioning',
  'Planning',
  'Assembling',
  'Briefing',
  'Active',
  'Succeeded',
  'Failed',
  'CleaningUp',
  'Expired',
]

function MissionsList() {
  const { missions, loading, error, refresh } = useMissions()
  const noData = missions.length === 0 && (loading || !!error)
  const ph = loading ? '…' : '—'
  const { table } = useTableFilter()
  const navigate = useNavigate()
  const [phaseFilter, setPhaseFilter] = useUrlParam('phase', 'All', PHASE_FILTERS)
  const [showWizard, setShowWizard] = useState(false)

  // Filtered missions
  const filteredMissions = useMemo(() => {
    return missions.filter(m => {
      if (phaseFilter !== 'All' && m.phase !== phaseFilter) return false
      return true
    })
  }, [missions, phaseFilter])

  // Summary stats
  const stats = useMemo(() => {
    const total = missions.length
    const active = missions.filter(m => m.phase === 'Active').length
    const succeeded = missions.filter(m => m.phase === 'Succeeded').length
    const failed = missions.filter(m => m.phase === 'Failed').length
    const totalCost = missions.reduce((sum, m) => sum + (parseFloat(m.totalCost) || 0), 0)
    return { total, active, succeeded, failed, totalCost }
  }, [missions])

  return (
    <div>
      {/* Header */}
      <PageHeader icon={Target} title="Missions" subtitle={loading || (error && missions.length === 0) ? undefined : countLabel(filteredMissions.length, missions.length, 'missions')}>
        <Button tone="gold" onClick={() => setShowWizard(true)}>
          <Plus className="w-4 h-4" />
          New Mission
        </Button>
        <RefreshButton onClick={refresh} loading={loading} />
      </PageHeader>

      {/* Summary Stats */}
      {/* placeholder while loading, dash after a failed first load */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-8">
        <StatCard label="Total Missions" value={noData ? ph : stats.total} />
        <StatCard label="Active" value={noData ? ph : stats.active} color="text-blue-400" />
        <StatCard label="Succeeded" value={noData ? ph : stats.succeeded} color="text-green-400" />
        <StatCard label="Failed" value={noData ? ph : stats.failed} color="text-red-400" />
        <StatCard label="Total Cost" value={noData ? ph : formatCost(stats.totalCost)} color="text-roundtable-gold" />
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-4 mb-6">
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-gray-400" />
          <span className="text-sm text-gray-400">Filters:</span>
        </div>

        {/* Phase Filter */}
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-400">Phase:</span>
          <div className="flex flex-wrap gap-2">
            {PHASE_FILTERS.map((phase) => (
              // eslint-disable-next-line no-restricted-syntax -- a phase filter chip toggle (aria-pressed)
              <button
                key={phase}
                onClick={() => setPhaseFilter(phase)}
                aria-pressed={phaseFilter === phase}
                // Stryker disable next-line StringLiteral: class names only, the chip's look; aria-pressed above is the tested state
                className={`text-xs px-2.5 py-1 rounded-lg transition-colors ${
                  // Stryker disable next-line ConditionalExpression,EqualityOperator: styling only, which chip gets the active colours
                  phaseFilter === phase
                    ? // Stryker disable next-line StringLiteral: class names only
                      'bg-roundtable-gold/20 border border-roundtable-gold/30 text-roundtable-gold'
                    : // Stryker disable next-line StringLiteral: class names only
                      'border border-roundtable-steel text-gray-400 hover:text-white hover:border-gray-500'
                }`}
              >
                {
                  // Stryker disable next-line ConditionalExpression,StringLiteral: the All chip reads "All" either way; a badge only changes its colour
                  phase === 'All' ? phase : <PhaseBadge phase={phase} />
                }
              </button>
            ))}
          </div>
        </div>

        {/* Active Filters Count */}
        {(phaseFilter !== 'All') && (
          <div className="ml-auto">
            <Button
              tone="ghost"
              size="sm"
              onClick={() => {
                // Stryker disable next-line StringLiteral: useUrlParams turns '' into the default, so the filter and URL are the same as with 'All'
                setPhaseFilter('All')
              }}
            >
              Clear filters ({filteredMissions.length} shown)
            </Button>
          </div>
        )}
      </div>

      <ListState loading={loading} error={error} count={missions.length} what="missions"
        icon={Target} emptyTitle="No missions found." emptySub="Create a mission to get started." onRetry={refresh}>
        {/* Filtered Empty State */}
        {filteredMissions.length === 0 && (
          <div className="text-center py-12">
            <Filter className="w-12 h-12 text-gray-500 mx-auto mb-3" />
            <p className="text-gray-400">No missions match your filters.</p>
            <Button
              tone="link"
              className="mt-2"
              onClick={() => {
                // Stryker disable next-line StringLiteral: useUrlParams turns '' into the default, so the filter and URL are the same as with 'All'
                setPhaseFilter('All')
              }}
            >
              Clear filters
            </Button>
          </div>
        )}

        {/* Mission Grid */}
        {
          // Stryker disable next-line ConditionalExpression,EqualityOperator: an empty grid renders nothing; the empty-state message above is what a user sees
          filteredMissions.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredMissions.map((mission) => (
                <MissionCard
                  key={mission.name}
                  mission={mission}
                  showTable={!table}
                  onDeleted={refresh}
                  href={`/missions/${encodeURIComponent(mission.name)}`}
                  onClick={() => navigate(`/missions/${encodeURIComponent(mission.name)}`)}
                />
              ))}
            </div>
          )
        }
      </ListState>

      {/* Mission Creation Wizard */}
      {showWizard && (
        <MissionWizard
          defaultTable={table}
          onClose={() => setShowWizard(false)}
          onCreated={() => { setShowWizard(false); refresh() }}
        />
      )}
    </div>
  )
}

/** Missions, with Round Tables as a second tab (`?tab=tables`). */
export function MissionsPage() {
  return (
    <Tabs tabs={MISSIONS_TABS} label="Missions views">
      {tab => (tab === 'tables' ? <RoundTablesPage /> : <MissionsList />)}
    </Tabs>
  )
}
