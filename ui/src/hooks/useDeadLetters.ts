import { usePolledFetch } from './usePolledFetch'
import { DEAD_LETTERS_URL, type DeadLetter } from '../lib/deadLetters'

export interface DeadLetterList { deadLetters?: DeadLetter[]; total?: number }

/** The dead-letter list URL for a state filter ('all' or '' = every state). */
// Stryker disable next-line StringLiteral: '' and 'all' both take the first branch (!state || state === 'all') and return the same URL, so the default is never observable
export function deadLettersUrl(state = 'all'): string {
  return !state || state === 'all' ? DEAD_LETTERS_URL : `${DEAD_LETTERS_URL}?state=${encodeURIComponent(state)}`
}

/**
 * The gateway's dead-letter list for a state, unfiltered by table (the gateway has no table
 * filter; callers narrow in the browser). Shared by every view loading the same state.
 * intervalMs <= 0 loads once (refresh() reloads). `data` is null until the first answer.
 */
// Stryker disable next-line StringLiteral: the default '' reaches deadLettersUrl, which returns the same URL for '' and 'all', so the default is never observable
export function useDeadLetters(state = 'all', intervalMs = 0) {
  return usePolledFetch<DeadLetterList | null>(deadLettersUrl(state), intervalMs, null)
}
