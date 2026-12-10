import { DashboardPage } from './Dashboard'
import { UsageTrends } from '../components/UsageTrends'

export function CostDashboardPage() {
  return (
    <>
      <DashboardPage defaultCostExpanded={true} />
      <UsageTrends />
    </>
  )
}
