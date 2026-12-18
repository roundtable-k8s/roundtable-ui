import type { Knight } from '../../hooks/useFleet'
import { formatAge } from '../../lib/format'

function statusLabel(k: Knight): string {
  switch (k.status) {
    case 'scaled-to-zero': return 'Scaled to zero'
    case 'starting': return 'Starting'
    case 'online': return 'Online'
    case 'offline': return 'Offline'
    default: return k.ready ? 'Online' : 'Offline'
  }
}

type DotTone = 'stale' | 'starting' | 'up' | 'down'

function dotTone(k: Knight): DotTone {
  if (k.status === 'scaled-to-zero') return 'stale'
  if (k.status === 'starting') return 'starting'
  return k.ready ? 'up' : 'down'
}

const DOT_CLASS: Record<DotTone, string> = {
  // Stryker disable next-line StringLiteral: colour classes are styling only; the tone is asserted through data-tone
  stale: 'bg-gray-500',
  // Stryker disable next-line StringLiteral: colour classes are styling only; the tone is asserted through data-tone
  starting: 'bg-amber-500',
  // Stryker disable next-line StringLiteral: colour classes are styling only; the tone is asserted through data-tone
  up: 'bg-green-500',
  // Stryker disable next-line StringLiteral: colour classes are styling only; the tone is asserted through data-tone
  down: 'bg-red-500',
}

/** `now` (ms) fixes the clock for uptime/age; defaults to the current time. */
export function StatusBar({ knight, now }: { knight: Knight; now?: number }) {
  const tone = dotTone(knight)
  return (
    <div className="flex items-center gap-3 flex-wrap">
      {/* Stryker disable next-line StringLiteral: the base classes are styling only; the tone is asserted through data-tone */}
      <span data-tone={tone} className={`w-2.5 h-2.5 rounded-full ${DOT_CLASS[tone]} animate-pulse`} />
      <span className="text-sm text-gray-300">{statusLabel(knight)}</span>
      <span className="text-xs text-gray-400">•</span>
      <span className="text-xs text-gray-400">{formatAge(knight.ready ? (knight.startedAt ?? knight.createdAt) : knight.createdAt, knight.age, now)} {knight.ready ? 'uptime' : 'age'}</span>
      <span className="text-xs text-gray-400">•</span>
      <span className="text-xs text-gray-400">{knight.restarts} restarts</span>
      <span className="text-xs text-gray-400">•</span>
      <span className="text-xs text-gray-400 font-mono break-all">{knight.name}</span>
    </div>
  )
}
