import { screen } from '@testing-library/react'

/** The text of a StatCard's value, found by its label (not a filter button with the same text). */
export function statValue(label: string): string {
  const p = screen.getAllByText(label).find((el) => el.tagName === 'P' && el.className.includes('text-xs'))
  if (!p) throw new Error(`no stat card labelled ${label}`)
  return p.closest('div.rounded-xl')!.querySelector('p.text-2xl')!.textContent ?? ''
}
