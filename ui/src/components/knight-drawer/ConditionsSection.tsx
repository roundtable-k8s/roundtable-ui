import { Activity } from 'lucide-react'
import { DataTable } from '../ui'
import type { KnightCondition } from '../../hooks/useFleet'

const TONE_CLASS: Record<string, string> = {
  // Stryker disable next-line StringLiteral: colour classes are styling only; the tone is asserted through data-tone
  ok: 'text-green-400 bg-green-500/10 border-green-500/20',
  // Stryker disable next-line StringLiteral: colour classes are styling only; the tone is asserted through data-tone
  bad: 'text-red-400 bg-red-500/10 border-red-500/20',
  // Stryker disable next-line StringLiteral: colour classes are styling only; the tone is asserted through data-tone
  unknown: 'text-yellow-400 bg-yellow-500/10 border-yellow-500/20',
}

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
              const tone = cond.status === 'True' ? 'ok' : cond.status === 'False' ? 'bad' : 'unknown'
              return (
                // Stryker disable next-line ConditionalExpression,EqualityOperator,ArithmeticOperator,StringLiteral: the divider under every row but the last is a visual rule only; no test can see a border in jsdom, and the extra class name on the last row is read by no style
                <tr key={cond.type} className={i < conditions.length - 1 ? 'border-b border-roundtable-steel/30' : ''}>
                  <td className="px-3 py-2 text-gray-200 font-medium">{cond.type}</td>
                  <td className="px-3 py-2">
                    {/* Stryker disable next-line StringLiteral: the pill padding and shape are styling only; the status text and tone are asserted */}
                    <span data-tone={tone} className={`px-2 py-0.5 rounded-full border ${TONE_CLASS[tone]}`}>{cond.status}</span>
                  </td>
                  <td className="px-3 py-2 text-gray-400 font-mono hidden sm:table-cell break-all">{cond.reason || cond.message || '—'}</td>
                </tr>
              )
            })}
      </DataTable>
    </div>
  )
}
