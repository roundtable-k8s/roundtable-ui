/**
 * Single source of truth for phase → badge colors across every resource
 * (Mission, Chain, ChainStep, RoundTable, Knight). Previously each page
 * carried its own partial, drifting copy of this map.
 */

import { toneClasses, type Tone, type ToneStrength } from './tone'

interface PhaseStyle { tone: Tone; strength: ToneStrength }

const GRAY: PhaseStyle = { tone: 'gray', strength: 'strong' }
const DIM: PhaseStyle = { tone: 'gray', strength: 'muted' }
const strong = (tone: Tone): PhaseStyle => ({ tone, strength: 'strong' })

export const PHASE_COLORS: Record<string, PhaseStyle> = {
  // Waiting / neutral
  Idle: GRAY,
  Pending: GRAY,
  Unknown: GRAY,
  Skipped: DIM,
  Expired: DIM,

  // In progress
  Provisioning: strong('blue'),
  Running: strong('blue'),
  StepRunning: strong('blue'),
  Active: strong('blue'),
  Planning: strong('indigo'),
  Assembling: strong('cyan'),
  Briefing: strong('purple'),

  // Healthy / done
  Ready: strong('green'),
  Succeeded: strong('green'),
  Completed: strong('green'), // legacy alias

  // Degraded
  Degraded: strong('yellow'),
  PartiallySucceeded: strong('yellow'),

  // Paused / cleanup
  Paused: strong('orange'),
  Suspended: strong('orange'),
  CleaningUp: strong('orange'),
  OverBudget: strong('orange'),

  // Failed
  Failed: strong('red'),
  Error: strong('red'),
}

/** Display words for a known phase ("PartiallySucceeded" → "Partially succeeded").
 *  A phase not in PHASE_COLORS is returned as given. */
export function phaseLabel(phase: string): string {
  if (!Object.prototype.hasOwnProperty.call(PHASE_COLORS, phase)) return phase
  // Stryker disable next-line ArrayDeclaration: unreachable fallback; every PHASE_COLORS key starts with a capital letter, so match() never returns null here
  const words = phase.match(/[A-Z][a-z0-9]*/g) ?? [phase]
  return words.map((w, i) => (i === 0 ? w : w.toLowerCase())).join(' ')
}

/** Tone and strength for a phase; unknown phases fall back to Pending. */
export function phaseStyle(phase: string): PhaseStyle {
  return PHASE_COLORS[phase] || PHASE_COLORS.Pending
}

export function phaseColor(phase: string): string {
  const { tone, strength } = phaseStyle(phase)
  return toneClasses(tone, strength)
}

/** Knight liveness dot colors (KnightCard pulsing indicator). */
export const KNIGHT_STATUS_DOT: Record<string, string> = {
  online: 'bg-green-500',
  offline: 'bg-red-500',
  starting: 'bg-yellow-500',
  busy: 'bg-blue-500',
  'scaled-to-zero': 'bg-gray-500',
}

export interface KnightDisplayStatus {
  /** The one status label, sentence case. */
  label: string
  /** Tailwind background class for the dot. */
  dot: string
  /** Only busy or starting knights pulse. */
  pulse: boolean
  /** Whether the phase pill adds anything the label does not say. */
  showPhase: boolean
  /** Label text colour class. */
  text: string
}

/**
 * One display status for a knight card: suspended on purpose, then scaled to
 * zero, then the reported status. The phase pill is kept only for phases that
 * add information (Degraded, Provisioning...), never "Suspended" next to a
 * label that already explains it, nor a phase equal to the label.
 */
export function knightDisplayStatus(k: { status: string; phase?: string; suspended?: boolean }): KnightDisplayStatus {
  const phaseAdds = (label: string) =>
    !!k.phase && k.phase !== 'Suspended' && k.phase.toLowerCase() !== label.toLowerCase()
  if (k.suspended) {
    // Stryker disable next-line StringLiteral: label text colour and weight are styling only; the label and the phase pill are asserted
    return { label: 'Suspended', dot: 'bg-red-500', pulse: false, showPhase: phaseAdds('Suspended'), text: 'text-red-400 font-semibold' }
  }
  if (k.status === 'scaled-to-zero') {
    // Stryker disable next-line StringLiteral: label text colour is styling only; the label, dot and phase pill are asserted
    return { label: 'Scaled to zero', dot: KNIGHT_STATUS_DOT['scaled-to-zero'], pulse: false, showPhase: phaseAdds('Scaled to zero'), text: 'text-gray-400' }
  }
  const label = k.status ? k.status.charAt(0).toUpperCase() + k.status.slice(1) : 'Unknown'
  return {
    label,
    dot: KNIGHT_STATUS_DOT[k.status] ?? 'bg-gray-500',
    pulse: k.status === 'busy' || k.status === 'starting',
    // "Ready" beside "Online"/"Busy" repeats the status line.
    showPhase: !!k.phase && k.phase.toLowerCase() !== k.status.toLowerCase()
      && !(k.phase === 'Ready' && (k.status === 'online' || k.status === 'busy')),
    // Stryker disable next-line StringLiteral: label text colour is styling only; the label is asserted
    text: 'text-gray-400',
  }
}
