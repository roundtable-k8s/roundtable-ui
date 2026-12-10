import { ShieldCheck, ShieldAlert, ShieldOff, ShieldQuestion } from 'lucide-react'
import type { KnightIsolation } from '../hooks/useFleet'
import { Badge } from './ui'
import { ISOLATION_TONE, ISOLATION_LABEL, isolationTooltip } from '../lib/isolation'

const ICON = {
  isolated: ShieldCheck,
  'opted-out': ShieldOff,
  'not-enforced': ShieldAlert,
  unknown: ShieldQuestion,
} as const

/** Isolated / opted out / not enforced badge with the reason on hover (#269). */
export function IsolationBadge({ isolation }: { isolation: KnightIsolation }) {
  const Icon = ICON[isolation.state] ?? ShieldQuestion
  const label = ISOLATION_LABEL[isolation.state] ?? isolation.state
  return (
    <Badge
      tone={ISOLATION_TONE[isolation.state] ?? ISOLATION_TONE.unknown}
      testId="isolation-badge"
      data-state={isolation.state}
      data-tone={ISOLATION_TONE[isolation.state] ?? ISOLATION_TONE.unknown}
      className="font-medium"
      title={isolationTooltip(isolation)}
      icon={<Icon className="w-3 h-3" aria-hidden />}
    >
      {label}
    </Badge>
  )
}
