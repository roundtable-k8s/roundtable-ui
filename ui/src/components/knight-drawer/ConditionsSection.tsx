import { Activity } from 'lucide-react'
import { DataTable } from '../ui'
import type { KnightCondition } from '../../hooks/useFleet'

export function ConditionsSection({ conditions }: { conditions: KnightCondition[] }) {
  return (
    <div>
      <h3 className="text-sm font-medium text-gray-400 mb-3 flex items-center gap-2">
        <Activity className="w-4 h-4" />
        Conditions
      </h3>
      <DataTable label="Conditions" size="xs" density="compact" columns={[
        // Stryker disable next-line StringLiteral: a column key is only a React list key on the header cell; the cells are rendered by position, so the key text is not observable
        { key: 'type', header: 'Type' },
        // Stryker disable next-line StringLiteral: a column key is only a React list key on the header cell; the cells are rendered by position, so the key text is not observable
        { key: 'status', header: 'Status' },
        // Stryker disable next-line StringLiteral: a column key is only a React list key on the header cell; the cells are rendered by position, so the key text is not observable
        { key: 'reason', header: 'Reason', className: 'hidden sm:table-cell' },
      ]}>
            {conditions.map((cond: KnightCondition, i: number) => {
              const statusColor =
                cond.status === 'True' ? 'text-green-400 bg-green-500/10 border-green-500/20' :
                cond.status === 'False' ? 'text-red-400 bg-red-500/10 border-red-500/20' :
                'text-yellow-400 bg-yellow-500/10 border-yellow-500/20'
              return (
                // Stryker disable next-line StringLiteral: the last row has no divider; an extra class name on it is not read by any style
                <tr key={cond.type} className={i < conditions.length - 1 ? 'border-b border-roundtable-steel/30' : ''}>
                  <td className="px-3 py-2 text-gray-200 font-medium">{cond.type}</td>
                  <td className="px-3 py-2">
                    {/* Stryker disable next-line StringLiteral: the pill padding and shape are styling only; the status text and its colour are asserted */}
                    <span className={`px-2 py-0.5 rounded-full border ${statusColor}`}>{cond.status}</span>
                  </td>
                  <td className="px-3 py-2 text-gray-400 font-mono hidden sm:table-cell break-all">{cond.reason || cond.message || '—'}</td>
                </tr>
              )
            })}
      </DataTable>
    </div>
  )
}
