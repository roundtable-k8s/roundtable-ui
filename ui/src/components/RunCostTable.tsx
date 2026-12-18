import type { Chain } from '../lib/types'
import { tokensText } from '../lib/cost'
import { CostTag } from './CostTag'
import { DataTable } from './ui'

/**
 * Cost and tokens per step of a chain run, with the run total (#270). Steps
 * without cost data show "—".
 */
export function RunCostTable({ chain }: { chain: Chain }) {
  const steps = chain.steps || []
  return (
    // Stryker disable next-line BooleanLiteral: framed only adds the card border and background; the table is the same without it, and it sits inside a drawer that already has a frame
    <DataTable label={`${chain.name} cost`} size="xs" density="tight" framed={false} className="mt-3" columns={[
      {
        // Stryker disable next-line StringLiteral: the key only names the column for React; the header text is asserted by the tests
        key: 'step',
        header: 'Step',
      },
      {
        // Stryker disable next-line StringLiteral: the key only names the column for React; the header text is asserted by the tests
        key: 'knight',
        header: 'Knight',
      },
      {
        // Stryker disable next-line StringLiteral: the key only names the column for React; the header text is asserted by the tests
        key: 'cost',
        header: 'Cost (USD)',
        // Stryker disable next-line StringLiteral: right alignment is a style class on the cell and header only; the figures are asserted as text
        align: 'right',
      },
      {
        // Stryker disable next-line StringLiteral: the key only names the column for React; the header text is asserted by the tests
        key: 'tokens',
        header: 'Tokens',
        // Stryker disable next-line StringLiteral: right alignment is a style class on the cell and header only; the figures are asserted as text
        align: 'right',
      },
    ]} footer={
      <tr className="border-t border-roundtable-steel text-white font-semibold">
        <td className="px-2 py-1" colSpan={2}>Total</td>
        <td className="px-2 py-1 text-right"><CostTag costUSD={chain.costUSD} notionalUSD={chain.notionalCostUSD} className="justify-end" /></td>
        <td className="px-2 py-1 text-right">{tokensText(chain.tokens)}</td>
      </tr>
    }>
        {steps.map(s => (
          <tr key={s.name} className="border-b border-roundtable-steel/30 text-gray-300">
            <td className="px-2 py-1">{s.name}</td>
            <td className="px-2 py-1 text-gray-400">{s.knight}</td>
            <td className="px-2 py-1 text-right"><CostTag costUSD={s.costUSD} notional={s.costNotional} className="justify-end" /></td>
            <td className="px-2 py-1 text-right text-gray-400">{tokensText(s.tokens)}</td>
          </tr>
        ))}
    </DataTable>
  )
}
