import type { MissionCondition } from '../hooks/useMissions'

/**
 * Plain-words explanations of the mission failure reasons the operator sets
 * (#851). The original reason and message are still shown next to them.
 */

/** Knight names from an operator message like "Knights not ready within 5m0s: [a b]" (Go's %v of a slice). */
export function knightsFromMessage(message: string | undefined): string[] {
  const m = message?.match(/\[([^\]]*)\]\s*$/)
  // Stryker disable next-line Regex: splitting on each single separator adds only empty entries, and filter(Boolean) drops those, so the result is the same
  return m ? m[1].split(/[\s,]+/).filter(Boolean) : []
}

function nameList(names: string[]): string {
  // Stryker disable next-line StringLiteral: nameList is only called with one or more names, and a single name is joined without a separator
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/**
 * A plain sentence for a condition, or null when its reason has none.
 * `notReady` names the knights that are not ready (from the mission's knight
 * statuses); without them the names are read from the condition's message.
 */
export function explainCondition(c: MissionCondition, notReady: string[] = []): string | null {
  // Stryker disable next-line StringLiteral: an absent message is only read for a bracketed list or a "planning failed" prefix, and a placeholder text has neither, so the result is the same
  const message = c.message ?? ''
  switch (c.reason) {
    case 'AssemblyTimeout': {
      const names = notReady.length > 0 ? notReady : knightsFromMessage(message)
      if (names.length === 0) return 'The mission gave up because its knights were not ready in time.'
      return `The mission gave up because ${names.length === 1 ? 'knight' : 'knights'} ${nameList(names)} ${names.length === 1 ? 'was' : 'were'} not ready in time.`
    }
    case 'Timeout':
      return 'The mission ran longer than its time limit and was stopped.'
    case 'OverBudget':
      return 'The mission spent more than its cost budget and was stopped.'
    case 'ChainFailed':
      return 'One or more of the mission’s chains failed.'
    case 'Failed':
      return /^planning failed/i.test(message) ? 'The planner could not make a plan for this mission.' : null
    default:
      return null
  }
}
