import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react'
import { CostDetailsPanel, type CostDetailsPanelProps, type CostTimeRange } from './CostDetailsPanel'
import type { CostEntry } from '../lib/dashboardCost'
import type { ChainCostRow } from '../lib/chainCost'

const meta: Meta<typeof CostDetailsPanel> = {
  title: 'Components/CostDetailsPanel',
  component: CostDetailsPanel,
  tags: ['autodocs'],
  decorators: [(Story) => <div className="max-w-4xl"><Story /></div>],
}
export default meta
type Story = StoryObj<typeof CostDetailsPanel>

const knights = ['galahad', 'lancelot', 'rt-ui', 'percival']
const entries: CostEntry[] = Array.from({ length: 24 }, (_, i) => ({
  knight: knights[i % knights.length], cost: Math.round((0.05 + ((i * 37) % 100) / 20) * 100) / 100,
  timestamp: `2026-11-${String(14 + (i % 7)).padStart(2, '0')}T${String(8 + (i % 10)).padStart(2, '0')}:00:00`,
  taskId: `task-${String(i + 1).padStart(4, '0')}`, success: i % 6 !== 5,
}))
const chainRows: ChainCostRow[] = [
  { key: 'pr-pipeline', runs: 14, costUSD: 18.4, notionalUSD: 6.1, latest: '2026-11-20T10:30:00Z' },
  { key: 'doc-sweep', runs: 3, costUSD: 0.9, notionalUSD: 0, latest: '2026-11-19T10:30:00Z' },
  { key: 'no-cost-chain', runs: 1, costUSD: null, notionalUSD: 0, latest: null },
]

/** Holds the panel's own UI state so the toggle and range buttons work in the story. */
function Stateful(props: Partial<CostDetailsPanelProps>) {
  const [expanded, setExpanded] = useState(props.expanded ?? true)
  const [range, setRange] = useState<CostTimeRange>(props.timeRange ?? 'week')
  return (
    <CostDetailsPanel
      entries={entries} chainRows={chainRows} eventsCoverage="last 200 events" onDownloadCsv={() => {}}
      {...props} expanded={expanded} onToggle={() => setExpanded((e) => !e)} timeRange={range} onTimeRange={setRange}
    />
  )
}

export const Expanded: Story = { render: () => <Stateful /> }
export const Collapsed: Story = { render: () => <Stateful expanded={false} /> }
export const NoData: Story = { render: () => <Stateful entries={[]} chainRows={[]} eventsCoverage="no events yet" /> }
export const TruncatedChainList: Story = { render: () => <Stateful chainsNote="Showing the 100 most recent chains" /> }
export const ManyEntriesAndLongNames: Story = {
  render: () => (
    <Stateful
      entries={Array.from({ length: 300 }, (_, i) => ({ ...entries[i % entries.length], knight: i % 3 === 0 ? 'a-knight-with-a-really-long-name' : entries[i % entries.length].knight, cost: 1000 + i, taskId: `task-${'0123456789abcdef'.repeat(3)}-${i}` }))}
      chainRows={[{ ...chainRows[0], key: 'a-run-template-with-a-really-long-name-that-has-to-wrap-in-the-table', costUSD: 12345.678 }]}
      eventsCoverage="last 200 events"
    />
  ),
}
