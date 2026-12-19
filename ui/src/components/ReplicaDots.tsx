import type { Knight } from '../hooks/useFleet'
import { podState } from '../lib/pods'

// Stryker disable next-line ObjectLiteral: the dot colours are styling only; the state is asserted through data-state and the pod title, and the repo lint rule forbids asserting Tailwind class names
const DOT: Record<string, string> = {
  // Stryker disable next-line StringLiteral: colour class only (see the ObjectLiteral note above)
  ready: 'bg-green-500',
  // Stryker disable next-line StringLiteral: colour class only (see the ObjectLiteral note above)
  starting: 'bg-yellow-500',
  // Stryker disable next-line StringLiteral: colour class only (see the ObjectLiteral note above)
  draining: 'bg-orange-500 animate-pulse',
}

/** Replica dots (ready / starting / draining) plus current/max; "scaled to zero" when parked. */
export function ReplicaDots({ knight }: { knight: Knight }) {
  const pods = knight.pods ?? []
  const sc = knight.scaling
  if (pods.length === 0 && !sc) return null
  const max = sc?.maxReplicas || Math.max(pods.length, 1)
  if (pods.length === 0 && knight.status === 'scaled-to-zero') {
    return <div className="text-xs text-gray-400" data-testid="replicas">Scaled to zero · 0/{max}</div>
  }
  const counts = (['ready', 'starting', 'draining'] as const)
    .map((st) => [st, pods.filter((p) => podState(p) === st).length] as const)
    .filter(([, n]) => n > 0)
    .map(([st, n]) => `${n} ${st}`)
  const summary = `${counts.join(', ')}${counts.length ? ', ' : ''}max ${max}`
  return (
    <div className="flex items-center gap-2" data-testid="replicas" title={summary}>
      <div className="flex gap-1">
        {pods.map((p) => (
          <span key={p.name} title={`${p.name} (${podState(p)})`} data-state={podState(p)}
            // Stryker disable next-line StringLiteral: the dot shape and colour are styling only (see DOT above)
            className={`w-2 h-2 rounded-full ${DOT[podState(p)]}`}>
            <span className="sr-only">{podState(p)}</span>
          </span>
        ))}
      </div>
      <span className="sr-only">{summary}</span>
      <span aria-hidden="true" className="text-xs text-gray-400 font-mono">{sc?.currentReplicas ?? pods.length}/{max}</span>
    </div>
  )
}
