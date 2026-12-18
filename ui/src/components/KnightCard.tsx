import { activatable, FOCUS_RING } from '../lib/activatable'
import { Shield, Wifi, WifiOff, Moon, RotateCw, Cpu, CheckCircle, XCircle, DollarSign } from 'lucide-react'
import type { Knight } from '../hooks/useFleet'
import { getKnightConfig, isAsleep } from '../lib/knights'
import { formatAge, formatRelativeTime } from '../lib/format'
import { ReplicaDots } from './ReplicaDots'
import { phaseColor, phaseLabel, knightDisplayStatus } from '../lib/status'
import { cardLoad, type CardEntry } from '../lib/cards'
import { sanitizeText } from '../lib/untrusted'
import { TableBadge } from './ui'
import { IsolationBadge } from './IsolationBadge'

interface KnightActivity {
  recent: number
  lastActive: string | null
  busy: boolean
  sparkline?: number[]
}

interface KnightCardProps {
  /** Show the table badge (when every table is listed together). */
  showTable?: boolean
  knight: Knight
  onClick?: () => void
  activity?: KnightActivity
  /** The knight's agent card (#243); absent → the card-less view. */
  card?: CardEntry
  /** Queued and in-flight task counts (#579); absent → no load line. */
  queue?: { pending: number; inFlight: number }
  /** Success rate per day (0..1, null = no data or no finished task), oldest first, from the usage records (#765). Absent → no sparkline. */
  successTrend?: (number | null)[]
}

/** "2 queued · 1 running"; muted when idle, amber while work waits or runs. */
function QueueLine({ queue }: { queue: { pending: number; inFlight: number } }) {
  // Stryker disable next-line ConditionalExpression,LogicalOperator,EqualityOperator: idle only picks the muted or amber colour of the line
  const idle = queue.pending === 0 && queue.inFlight === 0
  return (
    // Stryker disable next-line StringLiteral: class names only, no behaviour to check
    <p data-testid="knight-queue" className={`mt-3 text-xs text-center ${idle ? 'text-gray-400' : 'text-amber-400'}`}>
      {queue.pending} queued · {queue.inFlight} running
    </p>
  )
}

/** Live / not live badge plus load (active / max) from the knight's card. */
function CardStateBadge({ card, fallbackMax }: { card: CardEntry; fallbackMax?: number }) {
  const load = cardLoad(card, fallbackMax)
  // Stryker disable next-line StringLiteral: class names only, no behaviour to check
  const cardStateClass = `inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border ${
    // Stryker disable next-line StringLiteral: class names only, no behaviour to check
    card.live ? 'bg-green-500/10 text-green-400 border-green-500/20' : 'bg-gray-500/10 text-gray-400 border-gray-500/20'
  }`
  return (
    <span
      data-testid="card-state"
      className={cardStateClass}
      title={card.live ? 'Answering on NATS' : 'No running pod answered'}
    >
      {card.live ? 'live' : 'not live'}
      {card.live && load && (
        <span className="font-mono text-gray-300">· {load.active}{load.max !== undefined ? `/${load.max}` : ''}</span>
      )}
    </span>
  )
}

/** Success rate per day as a small line; a day without data breaks the line (never a zero). */
function SuccessSparkline({ rates }: { rates: (number | null)[] }) {
  const W = 70
  const H = 14
  const x = (i: number) => (rates.length > 1 ? (i / (rates.length - 1)) * W : W / 2)
  const y = (v: number) => H - 1 - v * (H - 2)
  const paths: string[] = []
  const dots: { x: number; y: number }[] = []
  let run: string[] = []
  const flush = () => {
    if (run.length > 1) paths.push(run.join(' '))
    run = []
  }
  rates.forEach((v, i) => {
    if (v == null) return flush()
    run.push(`${run.length ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`)
    const next = rates[i + 1]
    const prev = rates[i - 1]
    if (next == null && prev == null) dots.push({ x: x(i), y: y(v) })
    // Stryker disable next-line ConditionalExpression,CallExpression: the null branch above already flushes and the final flush() covers the last run, so this call changes nothing
    if (next == null) flush()
  })
  // Stryker disable next-line CallExpression: the null branch above already flushes the last run, so this final call changes nothing
  flush()
  const known = rates.filter((v): v is number => v != null)
  const last = known[known.length - 1]
  const label = known.length
    ? `Success rate per day, last 7 days: latest ${Math.round(last * 100)}%`
    : 'Success rate per day: no finished tasks in the last 7 days'
  return (
    <div data-testid="knight-success-trend" className="flex items-center justify-center gap-2 mt-2 text-[10px] text-gray-400">
      <span>7d success</span>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={label}>
        {paths.map((d, i) => <path key={i} d={d} fill="none" className="stroke-green-400" strokeWidth={1.5} />)}
        {dots.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r={1.5} className="fill-green-400" />)}
      </svg>
      <span>{known.length ? `${Math.round(last * 100)}%` : '—'}</span>
    </div>
  )
}

function MiniSparkline({ bars, active }: { bars: number[]; active: boolean }) {
  return (
    <div data-testid="activity-bars" className="flex items-end gap-0.5 h-4">
      {bars.map((v, i) => (
        <div
          key={i}
          // Stryker disable next-line StringLiteral: class names only, no behaviour to check
          className={`w-1.5 rounded-sm transition-all ${active ? 'bg-green-500/70' : 'bg-gray-600/50'}`}
          style={{ height: `${Math.max(v * 100, 10)}%` }}
        />
      ))}
    </div>
  )
}

function extractModelShortName(model?: string): string | null {
  if (!model) return null
  // Extract short name from strings like "claude-sonnet-4-20250514" or "anthropic/claude-sonnet-4"
  const match = model.match(/(?:claude-)?([a-z]+-\d+(?:-[a-z]+)?)/i)
  if (match) return match[1]
  // Fallback: just return last part after last slash or dash
  const parts = model.split(/[\/]/)
  return parts[parts.length - 1].split('-').slice(0, 2).join('-')
}

export function KnightCard({ knight, onClick, activity, card, showTable, queue, successTrend }: KnightCardProps) {
  const config = getKnightConfig(knight.name)
  const modelShortName = extractModelShortName(knight.model)
  const { tasksCompleted: done, tasksFailed: failed } = knight
  // Stryker disable next-line ConditionalExpression,LogicalOperator: an undefined count makes the sum NaN, and NaN > 0 is false, so these guards are redundant
  const total = done !== undefined && failed !== undefined ? done + failed : 0
  const successRate = total > 0 ? (done ?? 0) / total : null
  const suspended = knight.suspend || card?.card.roundtable.suspended === true
  const description = card?.card.description
  const display = knightDisplayStatus({ status: knight.status, phase: knight.phase, suspended })
  const asleep = isAsleep(knight, suspended)
  // Stryker disable next-line StringLiteral: class names only, no behaviour to check
  const titleClass = `text-sm ${config.color}`
  // Stryker disable next-line StringLiteral: class names only, no behaviour to check
  const labelClass = `text-xs ${display.text}`
  const pulseClass =
    display.pulse
      ? 'animate-pulse'
      // Stryker disable next-line StringLiteral: an extra class name instead of none is not observable
      : ''
  // Stryker disable next-line StringLiteral: class names only, no behaviour to check
  const dotClass = `w-2.5 h-2.5 rounded-full ${display.dot} ${pulseClass}`
  // Stryker disable next-line ConditionalExpression,LogicalOperator,EqualityOperator: active only picks the green or grey colour of the bars
  const sparkActive = activity ? activity.recent > 0 || activity.busy : false
  // Stryker disable next-line StringLiteral,ConditionalExpression,LogicalOperator,EqualityOperator: only the footer spacing and divider classes change
  const footerClass = `${activity || (knight.tasksCompleted !== undefined || knight.totalCost !== undefined) ? 'mt-2' : 'mt-3 pt-3 border-t border-roundtable-steel/50'} flex items-center justify-between`

  return (
    <div
      {...(onClick ? activatable(onClick) : {})}
      aria-label={`Open ${knight.name} details`}
      // Stryker disable next-line StringLiteral: class names only, no behaviour to check
      className={`bg-roundtable-slate border border-roundtable-steel rounded-xl p-5 hover:border-roundtable-gold/30 transition-all cursor-pointer group relative ${FOCUS_RING}`}
    >
      <div className="flex items-start justify-between gap-2 mb-4">
        <div className="flex items-center gap-3 min-w-[8rem] flex-1">
          <span className="text-2xl">{config.emoji}</span>
          <div className="min-w-0">
            <h3 title={knight.name} className="font-bold text-white capitalize truncate">{knight.name}</h3>
            {showTable && <TableBadge table={knight.table} />}
            <p className={titleClass}>{config.title}</p>
            {modelShortName && (
              <div className="mt-1 inline-flex items-center gap-1 bg-roundtable-navy/70 border border-roundtable-steel/50 rounded px-2 py-0.5">
                <Cpu className="w-3 h-3 text-gray-400" />
                <span data-testid="knight-model" className="text-xs text-gray-300 font-mono">{modelShortName}</span>
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1 shrink min-w-0 max-w-[50%]" data-testid="knight-status-area">
          <div className="flex items-center gap-2">
            <span data-testid="knight-status-dot" className={dotClass} />
            <span className={labelClass}>{display.label}</span>
          </div>
          <div data-testid="knight-badges" className="flex flex-wrap justify-end gap-1">
            {knight.runtime && (
              // Stryker disable StringLiteral,ConditionalExpression,EqualityOperator: the badge colour only, no behaviour to check
              <span className={`text-xs font-medium px-2 py-0.5 rounded border ${
                knight.runtime === 'sandbox'
                  ? 'bg-purple-500/20 text-purple-300 border-purple-500/30'
                  : 'bg-blue-500/20 text-blue-300 border-blue-500/30'
              }`}>
                {knight.runtime}
              </span>
              // Stryker restore StringLiteral,ConditionalExpression,EqualityOperator
            )}
            {knight.phase && display.showPhase && (
              // Stryker disable next-line StringLiteral: class names only, no behaviour to check
              <span title={knight.phase} className={`text-xs px-2 py-0.5 rounded border ${phaseColor(knight.phase)}`}>
                {phaseLabel(knight.phase)}
              </span>
            )}
            {card && !suspended && <CardStateBadge card={card} fallbackMax={knight.concurrency} />}
            {knight.isolation && <IsolationBadge isolation={knight.isolation} />}
          </div>
        </div>
      </div>

      {description && (
        <p data-testid="knight-description" className="text-xs text-gray-400 mb-3 line-clamp-2" title={sanitizeText(description)}>
          {sanitizeText(description)}
        </p>
      )}

      {(knight.pods || knight.scaling) && (
        <div data-testid="knight-replicas" className="mb-3"><ReplicaDots knight={knight} /></div>
      )}

      <div className="grid grid-cols-3 gap-3 text-center">
        <div className="bg-roundtable-navy/50 rounded-lg p-2">
          <div className="flex items-center justify-center gap-1 text-gray-400 mb-1">
            {knight.ready ? <Wifi className="w-3 h-3" /> : asleep ? <Moon className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
          </div>
          <p className="text-xs text-gray-400">{knight.ready ? 'Ready' : asleep ? 'Asleep' : 'Not Ready'}</p>
        </div>
        <div className="bg-roundtable-navy/50 rounded-lg p-2">
          <div className="flex items-center justify-center gap-1 text-gray-400 mb-1">
            <Shield className="w-3 h-3" />
            <span className="text-sm font-mono">{knight.domain}</span>
          </div>
          <p className="text-xs text-gray-400">Domain</p>
        </div>
        <div className="bg-roundtable-navy/50 rounded-lg p-2">
          <div className="flex items-center justify-center gap-1 text-gray-400 mb-1">
            <RotateCw className="w-3 h-3" />
            <span className="text-sm font-mono">{knight.restarts}</span>
          </div>
          <p className="text-xs text-gray-400">Restarts</p>
        </div>
      </div>

      {queue && <QueueLine queue={queue} />}
      {successTrend && <SuccessSparkline rates={successTrend} />}

      {/* Activity indicator */}
      {activity && (
        <div className="mt-3 pt-3 border-t border-roundtable-steel/50 flex items-center justify-between">
          <div className="flex items-center gap-2">
            {activity.busy ? (
              <>
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                <span className="text-xs text-amber-400">Working...</span>
              </>
            ) : activity.recent > 0 ? (
              <span className="text-xs text-gray-400">{activity.recent} tasks recently</span>
            ) : activity.lastActive ? (
              <span className="text-xs text-gray-400">Last active {formatRelativeTime(activity.lastActive)}</span>
            ) : (
              <span className="text-xs text-gray-400">Idle</span>
            )}
          </div>
          <MiniSparkline bars={activity.sparkline || [0, 0, 0, 0, 0]} active={sparkActive} />
        </div>
      )}

      {/* Performance metrics */}
      {(knight.tasksCompleted !== undefined || knight.totalCost !== undefined) && (
        <div className="mt-3 pt-3 border-t border-roundtable-steel/50">
          <div className="grid grid-cols-3 gap-2 text-center">
            {knight.tasksCompleted !== undefined && (
              <div className="bg-roundtable-navy/30 rounded p-1.5">
                <div className="flex items-center justify-center gap-1 mb-0.5">
                  <CheckCircle className="w-3 h-3 text-green-400" />
                  <span className="text-xs font-mono text-white">{knight.tasksCompleted}</span>
                </div>
                <p className="text-[10px] text-gray-400">completed</p>
              </div>
            )}
            {successRate !== null && (
              <div className="bg-roundtable-navy/30 rounded p-1.5">
                <div className="flex items-center justify-center gap-1 mb-0.5">
                  {successRate >= 0.9 ? (
                    <CheckCircle className="w-3 h-3 text-green-400" />
                  ) : successRate >= 0.7 ? (
                    <Shield className="w-3 h-3 text-yellow-400" />
                  ) : (
                    <XCircle className="w-3 h-3 text-red-400" />
                  )}
                  <span className="text-xs font-mono text-white">{(successRate * 100).toFixed(0)}%</span>
                </div>
                <p className="text-[10px] text-gray-400">success</p>
              </div>
            )}
            {knight.totalCost && (
              <div className="bg-roundtable-navy/30 rounded p-1.5">
                <div className="flex items-center justify-center gap-1 mb-0.5">
                  <DollarSign className="w-3 h-3 text-blue-400" />
                  <span className="text-xs font-mono text-white">{knight.totalCost}</span>
                </div>
                <p className="text-[10px] text-gray-400">cost</p>
              </div>
            )}
          </div>
        </div>
      )}

      <div className={footerClass}>
        <p className="text-xs text-gray-400 truncate font-mono">{formatAge(knight.ready ? (knight.startedAt ?? knight.createdAt) : knight.createdAt, knight.age)} {knight.ready ? 'uptime' : 'age'}</p>
        <span className="text-xs text-gray-400 group-hover:text-roundtable-gold/60 transition-colors">inspect →</span>
      </div>
    </div>
  )
}
