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

  it('hides a phase that only repeats the status, whatever its case', () => {
    expect(knightDisplayStatus({ status: 'offline', phase: 'offline' }).showPhase).toBe(false)
    expect(knightDisplayStatus({ status: 'offline', phase: 'Offline' }).showPhase).toBe(false)
  })
})

describe('knightDisplayStatus dot colour and label', () => {
  it.each([
    ['online', 'bg-green-500'],
    ['offline', 'bg-red-500'],
    ['starting', 'bg-yellow-500'],
    ['busy', 'bg-blue-500'],
    ['scaled-to-zero', 'bg-gray-500'],
  ])('status %s has its own dot colour (%s)', (status, dot) => {
    expect(knightDisplayStatus({ status }).dot).toBe(dot)
  })

  it('an unrecognised status gets the grey dot and its name capitalised', () => {
    expect(knightDisplayStatus({ status: 'weird' })).toMatchObject({ label: 'Weird', dot: 'bg-gray-500', pulse: false })
  })

  it('an empty status reads Unknown with the grey dot', () => {
    expect(knightDisplayStatus({ status: '' })).toMatchObject({ label: 'Unknown', dot: 'bg-gray-500' })
  })
})

describe('knightDisplayStatus phase pill for suspended and scaled-to-zero knights', () => {
  it('a suspended knight shows a phase that adds information', () => {
    expect(knightDisplayStatus({ status: 'online', phase: 'Degraded', suspended: true }).showPhase).toBe(true)
  })

  it('a suspended knight does not repeat its label as the phase, whatever the case', () => {
    expect(knightDisplayStatus({ status: 'online', phase: 'suspended', suspended: true }).showPhase).toBe(false)
  })

  it('a scaled-to-zero knight shows a phase that adds information', () => {
    expect(knightDisplayStatus({ status: 'scaled-to-zero', phase: 'Provisioning' }).showPhase).toBe(true)
  })

  it('a scaled-to-zero knight does not repeat its label as the phase, whatever the case', () => {
    expect(knightDisplayStatus({ status: 'scaled-to-zero', phase: 'Scaled to zero' }).showPhase).toBe(false)
    expect(knightDisplayStatus({ status: 'scaled-to-zero', phase: 'SCALED TO ZERO' }).showPhase).toBe(false)
  })
})
