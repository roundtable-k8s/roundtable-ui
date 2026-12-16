import { describe, it, expect } from 'vitest'
import { explainCondition, knightsFromMessage } from './missionFailure'

describe('explainCondition (#851)', () => {
  it('names the knights of an assembly timeout, from the statuses or else the message', () => {
    const c = { type: 'KnightsReady', status: 'False', reason: 'AssemblyTimeout', message: 'Knights not ready within 5m0s: [kay patsy]' }
    expect(explainCondition(c, ['galahad'])).toBe('The mission gave up because knight galahad was not ready in time.')
    expect(explainCondition(c)).toBe('The mission gave up because knights kay and patsy were not ready in time.')
    expect(explainCondition({ ...c, message: '' })).toBe('The mission gave up because its knights were not ready in time.')
  })

  it.each([
    ['Timeout', undefined, 'The mission ran longer than its time limit and was stopped.'],
    ['OverBudget', undefined, 'The mission spent more than its cost budget and was stopped.'],
    ['ChainFailed', undefined, 'One or more of the mission’s chains failed.'],
    ['Failed', 'Planning failed: no knights', 'The planner could not make a plan for this mission.'],
  ])('explains %s', (reason, message, want) => {
    expect(explainCondition({ type: 'Complete', status: 'True', reason, message })).toBe(want)
  })

  it('has no sentence for other reasons', () => {
    expect(explainCondition({ type: 'Complete', status: 'True', reason: 'Succeeded' })).toBeNull()
    expect(explainCondition({ type: 'Complete', status: 'True', reason: 'Failed', message: 'something else' })).toBeNull()
  })

  it('reads Go slice names from a message', () => {
    expect(knightsFromMessage('Knights not ready within 1m0s: [a b c]')).toEqual(['a', 'b', 'c'])
    expect(knightsFromMessage('no list')).toEqual([])
    expect(knightsFromMessage(undefined)).toEqual([])
  })
})
