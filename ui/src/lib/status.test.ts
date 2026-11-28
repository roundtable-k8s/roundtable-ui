import { describe, it, expect } from 'vitest'
import { phaseColor, phaseLabel, knightDisplayStatus } from './status'

const PENDING = phaseColor('Pending')

// Phases the CRDs (and the comments in types.ts / useFleet.ts) name.
const KNOWN: Record<string, string> = {
  Pending: 'gray', Idle: 'gray', Unknown: 'gray', Skipped: 'gray', Expired: 'gray',
  Provisioning: 'blue', Running: 'blue', StepRunning: 'blue', Active: 'blue',
  Planning: 'indigo', Assembling: 'cyan', Briefing: 'purple',
  Ready: 'green', Succeeded: 'green', Completed: 'green',
  Degraded: 'yellow', PartiallySucceeded: 'yellow',
  Paused: 'orange', Suspended: 'orange', CleaningUp: 'orange', OverBudget: 'orange',
  Failed: 'red', Error: 'red',
}

describe('phaseColor', () => {
  it.each(Object.entries(KNOWN))('%s maps to a %s badge', (phase, colour) => {
    expect(phaseColor(phase)).toContain(`bg-${colour}-500/20`)
  })

  it('falls back to Pending for an unknown or empty phase', () => {
    expect(phaseColor('Bogus')).toBe(PENDING)
    expect(phaseColor('')).toBe(PENDING)
  })

  it('is case sensitive: a mis-cased phase falls back', () => {
    expect(phaseColor('failed')).toBe(PENDING)
  })
})

describe('knightDisplayStatus', () => {
  it('suspended on purpose wins, steady, red', () => {
    const s = knightDisplayStatus({ status: 'scaled-to-zero', phase: 'Suspended', suspended: true })
    expect(s).toMatchObject({ label: 'Suspended', pulse: false, showPhase: false })
    expect(s.dot).toBe('bg-red-500')
  })
  it('scaled to zero with phase Suspended shows no phase pill', () => {
    expect(knightDisplayStatus({ status: 'scaled-to-zero', phase: 'Suspended' })).toMatchObject({ label: 'Scaled to zero', pulse: false, showPhase: false })
  })
  it('scaled to zero with no phase', () => {
    expect(knightDisplayStatus({ status: 'scaled-to-zero' })).toMatchObject({ label: 'Scaled to zero', pulse: false, showPhase: false })
  })
  it('online is steady', () => {
    expect(knightDisplayStatus({ status: 'online', phase: 'Ready' })).toMatchObject({ label: 'Online', pulse: false, showPhase: false })
  })
  it('busy pulses', () => {
    expect(knightDisplayStatus({ status: 'busy' })).toMatchObject({ label: 'Busy', pulse: true, showPhase: false })
  })
  it('starting pulses', () => {
    expect(knightDisplayStatus({ status: 'starting', phase: 'Provisioning' })).toMatchObject({ label: 'Starting', pulse: true, showPhase: true })
  })
  it('offline is steady', () => {
    expect(knightDisplayStatus({ status: 'offline' })).toMatchObject({ label: 'Offline', pulse: false })
  })
  it('degraded keeps its phase pill', () => {
    expect(knightDisplayStatus({ status: 'online', phase: 'Degraded' })).toMatchObject({ showPhase: true })
  })
})

describe('phaseLabel', () => {
  it.each([
    ['CleaningUp', 'Cleaning up'],
    ['PartiallySucceeded', 'Partially succeeded'],
    ['StepRunning', 'Step running'],
    ['OverBudget', 'Over budget'],
    ['Active', 'Active'],
    ['some-unknown_phase', 'some-unknown_phase'],
    ['UnknownPhase', 'UnknownPhase'],
    ['', ''],
  ])('%s -> %s', (raw, label) => expect(phaseLabel(raw)).toBe(label))
})

describe('knightDisplayStatus phase pill', () => {
  it('hides Ready beside Online or Busy but shows other phases', () => {
    expect(knightDisplayStatus({ status: 'online', phase: 'Ready' }).showPhase).toBe(false)
    expect(knightDisplayStatus({ status: 'busy', phase: 'Ready' }).showPhase).toBe(false)
    expect(knightDisplayStatus({ status: 'online', phase: 'Degraded' }).showPhase).toBe(true)
    expect(knightDisplayStatus({ status: 'offline', phase: 'Ready' }).showPhase).toBe(true)
  })
})
