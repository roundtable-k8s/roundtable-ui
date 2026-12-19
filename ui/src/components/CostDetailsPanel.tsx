import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { DollarSign, Link2, TrendingUp, Calendar, ChevronDown, ChevronRight, Download } from 'lucide-react'
import { EmptyState, ProgressBar, Button, DataTable } from './ui'
import { CostTag } from './CostTag'
import { formatCost, formatTimestamp } from '../lib/format'
import { getKnightConfig } from '../lib/knights'
import { uniqueKeys } from '../lib/events'
import { buildCostPanelData, type CostEntry } from '../lib/dashboardCost'
import type { ChainCostRow } from '../lib/chainCost'

export type CostTimeRange = 'day' | 'week' | 'month'

export interface CostDetailsPanelProps {
  entries: CostEntry[]
  chainRows: ChainCostRow[]
  timeRange: CostTimeRange
  onTimeRange: (range: CostTimeRange) => void
  expanded: boolean
  onToggle: () => void
  onDownloadCsv: () => void
  /** What span of time the buffered task events cover (#661). */
  eventsCoverage: string
  /** Set when the chain list is truncated. */
  chainsNote?: string | null
  /** Extra sections shown below the figures when the panel is open. */
  children?: ReactNode
}

/** The collapsible "Cost Details" section of the dashboard. */
export function CostDetailsPanel({
  entries, chainRows, timeRange, onTimeRange, expanded, onToggle, onDownloadCsv, eventsCoverage, chainsNote, children,
}: CostDetailsPanelProps) {
  const costPanelData = useMemo(() => buildCostPanelData(entries), [entries])
  const chainCostRows = chainRows
  return (
    <div className="mt-6 bg-roundtable-slate border border-roundtable-steel rounded-xl overflow-hidden">
      {/* eslint-disable-next-line no-restricted-syntax -- disclosure header, not a design-system button */}
      <button
        onClick={onToggle}
        aria-expanded={expanded}
        className="w-full flex flex-wrap items-center justify-between gap-y-2 px-5 py-4 hover:bg-roundtable-steel/20 transition-colors"
      >
        <h2 className="text-lg font-semibold text-white flex items-center gap-2">
          <DollarSign className="w-5 h-5 text-roundtable-gold" />
          Cost Details
        </h2>
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-400">
            {entries.length} tasks · {eventsCoverage}
          </span>
          {expanded ? <ChevronDown className="w-4 h-4 text-gray-400" /> : <ChevronRight className="w-4 h-4 text-gray-400" />}
        </div>
      </button>

      {expanded && (
        <div className="px-5 pb-5">
          {/* Summary: task figures cover the event buffer only */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mb-5">
            <div className="flex items-center gap-4">
              <span className="text-2xl font-bold text-roundtable-gold">{formatCost(costPanelData.totalCost)}</span>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-400">
              <span><span className="text-white font-medium">{entries.length}</span> tasks</span>
              <span><span className="text-white font-medium">{costPanelData.costByKnight.length}</span> active knights</span>
              <span>avg <span className="text-roundtable-gold font-medium">{entries.length > 0 ? formatCost(costPanelData.totalCost / entries.length) : '$0.00'}</span>/task</span>
            </div>
            <div className="flex flex-col items-end gap-1">
              <Button size="sm" onClick={onDownloadCsv} aria-label="Download CSV" icon={<Download className="w-3.5 h-3.5" />}>
                Download CSV
              </Button>
              <span className="text-xs text-gray-400" data-testid="cost-coverage">Task figures: {eventsCoverage}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
            {/* Cost by Knight */}
            <div>
              <h3 className="text-sm font-semibold text-gray-300 mb-3 flex items-center gap-2">
                <DollarSign className="w-4 h-4 text-roundtable-gold" /> Cost by Knight
              </h3>
              {costPanelData.costByKnight.length === 0 ? (
                <EmptyState title="No cost data available" />
              ) : (
                <div className="space-y-3">
                  {costPanelData.costByKnight.map(({ knight, cost, tasks, failures }) => {
                    const cfg = getKnightConfig(knight)
                    // Stryker disable next-line OptionalChaining: the list is non-empty inside map, so the guard never fires
                    const barWidth = (cost / (costPanelData.costByKnight[0]?.cost || 1)) * 100
                    return (
                      <div key={knight} className="space-y-1">
                        <div className="flex items-center justify-between text-sm">
                          <div className="flex items-center gap-2">
                            <span className={cfg.color}>{cfg.emoji}</span>
                            <span className="text-gray-300 capitalize">{knight}</span>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="text-gray-400 text-xs">{tasks} tasks</span>
                            {failures > 0 && <span className="text-red-400 text-xs">{failures} failed</span>}
                            <span className="text-roundtable-gold font-medium">{formatCost(cost)}</span>
                          </div>
                        </div>
                        <ProgressBar percent={barWidth} fillClass="bg-roundtable-gold/40" heightClass="h-2" />
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Daily trend */}
            <div>
              <h3 className="text-sm font-semibold text-gray-300 mb-3 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-blue-400" /> Daily Cost Trend
              </h3>
              {costPanelData.dailyCosts.length === 0 ? (
                <EmptyState title="No trend data available" />
              ) : (
                <div className="space-y-2">
                  {costPanelData.dailyCosts.map(({ day, date, cost }) => {
                    const maxCost = Math.max(...costPanelData.dailyCosts.map(d => d.cost), 1)
                    return (
                      <div key={day} className="space-y-1">
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-gray-400">{date}</span>
                          <span className="text-roundtable-gold font-medium">{formatCost(cost)}</span>
                        </div>
                        <ProgressBar percent={(cost / maxCost) * 100} fillClass="bg-blue-400/40" heightClass="h-2" />
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Cost by chain */}
          <div className="mb-6">
            <h3 className="text-sm font-semibold text-gray-300 mb-3 flex items-center gap-2">
              <Link2 className="w-4 h-4 text-roundtable-gold" /> Cost by Chain
              {chainsNote && (
                <span className="text-xs text-yellow-400 font-normal" data-testid="cost-chains-truncated">{chainsNote}</span>
              )}
              <span className="ml-auto flex gap-1.5 font-normal">
      {(['day', 'week', 'month'] as const).map(range => (
        // eslint-disable-next-line no-restricted-syntax -- chip toggle (time range), not a design-system button
        <button
          key={range}
          onClick={() => onTimeRange(range)}
          aria-pressed={timeRange === range}
          // Stryker disable next-line StringLiteral: style classes only, no behaviour to check
          className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
            // Stryker disable next-line ConditionalExpression,EqualityOperator: the active look is style only; the same comparison is asserted through aria-pressed above
            timeRange === range
              // Stryker disable next-line StringLiteral: style classes only; the active state is asserted through aria-pressed
              ? 'bg-roundtable-gold/20 text-roundtable-gold border border-roundtable-gold/30'
              // Stryker disable next-line StringLiteral: style classes only; the active state is asserted through aria-pressed
              : 'bg-roundtable-steel/50 text-gray-400 hover:text-gray-300'
          }`}
        >
          {range === 'day' ? 'Last 24h' : range === 'week' ? 'Last 7 days' : 'Last 30 days'}
        </button>
      ))}
              </span>
            </h3>
            {chainCostRows.length === 0 ? (
              <EmptyState title="No chain runs in this range" />
            ) : (
              // Stryker disable next-line BooleanLiteral: the table frame is a style, no behaviour to check
              <DataTable label="Cost by chain" density="compact" framed={false} columns={[
                // Stryker disable next-line StringLiteral: a column key is only the React key of its header; the header text is asserted
                { key: 'chain', header: 'Chain' },
                // Stryker disable next-line StringLiteral: a column key is only the React key of its header; the header text is asserted
                { key: 'runs',
                  // Stryker disable next-line StringLiteral: text alignment is a style class; the header text is asserted
                  header: 'Runs', align: 'right' },
                // Stryker disable next-line StringLiteral: a column key is only the React key of its header; the header text is asserted
                { key: 'latest', header: 'Latest run' },
                // Stryker disable next-line StringLiteral: a column key is only the React key of its header; the header text is asserted
                { key: 'cost',
                  // Stryker disable next-line StringLiteral: text alignment is a style class; the header text is asserted
                  header: 'Cost', align: 'right' },
              ]}>
                    {chainCostRows.map(row => (
                      <tr key={row.key} className="border-b border-roundtable-steel/30 last:border-0">
                        <td className="px-3 py-2">
                          <Link to={`/chains?chain=${encodeURIComponent(row.key)}`} className="text-gray-300 text-sm hover:underline">{row.key}</Link>
                        </td>
                        <td className="px-3 py-2 text-right text-gray-400 text-xs">{row.runs}</td>
                        <td className="px-3 py-2">
                          <span className="text-gray-400 text-xs">{row.latest ? formatTimestamp(row.latest) : '—'}</span>
                        </td>
                        <td className="px-3 py-2 text-right text-roundtable-gold font-medium text-sm">
                          <CostTag
                            // Stryker disable next-line ConditionalExpression: String(null) is 'null', which parseUSD reads as no cost, so CostTag shows the same '—'
                            costUSD={row.costUSD === null ? null : String(row.costUSD)}
                            notionalUSD={String(row.notionalUSD)}
                            className="justify-end"
                          />
                        </td>
                      </tr>
                    ))}
              </DataTable>
            )}
          </div>

          {/* Most expensive tasks */}
          <div>
            <h3 className="text-sm font-semibold text-gray-300 mb-3 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-green-400" /> Most Expensive Tasks
            </h3>
            {costPanelData.topTasks.length === 0 ? (
              <EmptyState title="No task data available" />
            ) : (
              // Stryker disable next-line BooleanLiteral: the table frame is a style, no behaviour to check
              <DataTable label="Most expensive tasks" density="compact" framed={false} columns={[
                // Stryker disable next-line StringLiteral: a column key is only the React key of its header; the header text is asserted
                { key: 'knight', header: 'Knight' },
                // Stryker disable next-line StringLiteral: a column key is only the React key of its header; the header text is asserted
                { key: 'task', header: 'Task ID' },
                // Stryker disable next-line StringLiteral: a column key is only the React key of its header; the header text is asserted
                { key: 'time', header: 'Time' },
                // Stryker disable next-line StringLiteral: a column key is only the React key of its header; the header text is asserted
                { key: 'cost',
                  // Stryker disable next-line StringLiteral: text alignment is a style class; the header text is asserted
                  header: 'Cost', align: 'right' },
                // Stryker disable next-line StringLiteral: a column key is only the React key of its header; the header text is asserted
                { key: 'status',
                  // Stryker disable next-line StringLiteral: text alignment is a style class; the header text is asserted
                  header: 'Status', align: 'center' },
              ]}>
                    {(() => {
                      const taskKeys = uniqueKeys(costPanelData.topTasks.map(t => `${t.knight}:${t.taskId}`))
                      return costPanelData.topTasks.map((task, i) => {
                      const cfg = getKnightConfig(task.knight)
                      // Stryker disable next-line StringLiteral: badge colours are style classes only; the label is asserted
                      const badgeClass = task.success ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-300'
                      return (
                        <tr key={taskKeys[i]} className="border-b border-roundtable-steel/30 last:border-0">
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-2">
                              <span className={cfg.color}>{cfg.emoji}</span>
                              <span className="text-gray-300 text-sm capitalize">{task.knight}</span>
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <span className="text-gray-400 text-xs font-mono truncate max-w-[200px] block">{task.taskId}</span>
                          </td>
                          <td className="px-3 py-2">
                            <span className="text-gray-400 text-xs">{formatTimestamp(task.timestamp)}</span>
                          </td>
                          <td className="px-3 py-2 text-right">
                            <span className="text-roundtable-gold font-medium text-sm">{formatCost(task.cost)}</span>
                          </td>
                          <td className="px-3 py-2 text-center">
                            <span
                              // Stryker disable next-line StringLiteral: the badge size and shape are style classes only; the label is asserted
                              className={`text-xs px-2 py-0.5 rounded-full ${badgeClass}`}
                            >
                              {task.success ? 'Success' : 'Failed'}
                            </span>
                          </td>
                        </tr>
                      )
                    }) })()}
              </DataTable>
            )}
          </div>
          {children}
        </div>
      )}
    </div>
  )
}
