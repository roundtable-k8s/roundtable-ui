import { Link } from 'react-router-dom'
import { Users, Link2, CheckCircle, XCircle, Zap, Hash, Moon } from 'lucide-react'
import { usePolledFetch } from '../hooks/usePolledFetch'
import type { ChainStatus, KnightStatus } from '../hooks/useMissions'
import { getKnightConfig } from '../lib/knights'
import { phaseColor } from '../lib/status'
import { CostTag } from './CostTag'
import { tokensText } from '../lib/cost'
import { MissionResultsView } from './MissionResults'

export function MissionResults({ name }: { name: string }) {
  const { data, loading, error, errorStatus } = usePolledFetch<Record<string, unknown> | null>(
    `/api/missions/${encodeURIComponent(name)}/results`, 0, null)
  const notFound = errorStatus === 404

  if (loading) return <p className="text-xs text-gray-400 py-2">Loading results...</p>
  if (notFound) return <p className="text-xs text-gray-400 py-2">No results stored yet</p>
  if (error && !notFound) return <p className="text-xs text-red-400 py-2">Could not load results: {error}</p>

  return <MissionResultsView data={data} />
}

/** Knight statuses; `asleep` names the knights scaled to zero, shown "Asleep" rather than "Not Ready" (#851). */
export function KnightStatusList({ statuses, asleep }: { statuses: KnightStatus[]; asleep?: (name: string) => boolean }) {
  return (
    <div className="space-y-2">
      {statuses.map((knight) => {
        const config = getKnightConfig(knight.name)
        // Stryker disable next-line BooleanLiteral, UnaryOperator: sleeping is only read in truthy checks (label and icon), so dropping the !! coercion changes nothing
        const sleeping = !knight.ready && !!asleep?.(knight.name)
        const label = knight.ready ? 'Ready' : sleeping ? 'Asleep' : 'Not Ready'
        // Stryker disable next-line StringLiteral: the three colour classes are styling only; the label text next to them carries the state and is tested
        const labelCls = knight.ready ? 'text-green-400' : sleeping ? 'text-gray-400' : 'text-red-400'
        return (
          <div key={knight.name} className="bg-roundtable-navy/50 rounded-lg p-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-lg">{config.emoji}</span>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-sm text-white font-medium capitalize">{knight.name}</span>
                  {knight.ephemeral && (
                    <span className="text-xs px-1.5 py-0.5 rounded bg-yellow-500/20 text-yellow-400 border border-yellow-500/30 flex items-center gap-0.5">
                      <Zap className="w-2.5 h-2.5" />
                      ephemeral
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  <div className="flex items-center gap-1">
                    {knight.ready ? (
                      <CheckCircle className="w-3 h-3 text-green-400" />
                    ) : sleeping ? (
                      <Moon className="w-3 h-3 text-gray-400" />
                    ) : (
                      <XCircle className="w-3 h-3 text-red-400" />
                    )}
                    {/* Stryker disable next-line StringLiteral: a class string only; the label text is what a user reads and is tested */}
                    <span className={`text-xs ${labelCls}`}>{label}</span>
                  </div>
                  <div className="flex items-center gap-1 text-xs text-gray-400">
                    <Hash className="w-3 h-3" />
                    <span>{knight.tasksCompleted} tasks</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** Chain statuses; with `chainHref` the chain name links to that URL. */
export function ChainStatusList({ statuses, chainHref }: { statuses: ChainStatus[]; chainHref?: (chain: ChainStatus) => string }) {
  return (
    <div className="space-y-2">
      {statuses.map((chain) => (
        <div key={chain.chainCRName} className="bg-roundtable-navy/50 rounded-lg p-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-gray-400" />
            <div>
              {chainHref
                ? <Link to={chainHref(chain)} className="text-sm text-roundtable-gold hover:underline font-medium">{chain.name}</Link>
                : <span className="text-sm text-white font-medium">{chain.name}</span>}
              <div className="text-xs text-gray-400 font-mono">{chain.chainCRName}</div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right text-xs" aria-label={`${chain.name} cost`}>
              <CostTag costUSD={chain.costUSD} notionalUSD={chain.notionalCostUSD} className="text-gray-300" />
              <div className="text-gray-400">{tokensText(chain.tokens)}</div>
            </div>
            {/* Stryker disable next-line StringLiteral: a class string only; the phase text is what a user reads */}
            <span className={`text-xs px-2 py-0.5 rounded border ${phaseColor(chain.phase)}`}>
              {chain.phase}
            </span>
          </div>
        </div>
      ))}
    </div>
  )
}
