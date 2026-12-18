import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { RecentActivitySection } from './RecentActivitySection'
import { recentEntries } from '../../test/fixtures/knightDrawer'

const HINT = 'Send a task to see activity here'

function headingText() {
  return screen.getByRole('heading', { name: /recent activity/i }).textContent?.trim()
}

describe('RecentActivitySection', () => {
  it('shows the entry count in the title when there are entries', () => {
    render(<RecentActivitySection recent={recentEntries} recentLoading={false} />)
    expect(headingText()).toBe('Recent Activity (4 entries)')
  })

  it('shows only the title, with no count, when there are no entries', () => {
    render(<RecentActivitySection recent={[]} recentLoading={false} />)
    expect(headingText()).toBe('Recent Activity')
  })

  it('renders every entry it is given', () => {
    render(<RecentActivitySection recent={recentEntries} recentLoading={false} />)
    expect(screen.getByText('Triage CVE-2026-1234 against the fleet images.')).toBeInTheDocument()
    expect(screen.getByText('Two images carry the vulnerable package; neither exposes the affected endpoint.')).toBeInTheDocument()
  })

  it('asks for a task when nothing is loading and there are no entries', () => {
    render(<RecentActivitySection recent={[]} recentLoading={false} />)
    expect(screen.getByText(HINT)).toBeInTheDocument()
  })

  it('does not ask for a task while loading, even with no entries', () => {
    render(<RecentActivitySection recent={[]} recentLoading={true} />)
    expect(screen.queryByText(HINT)).toBeNull()
  })

  it('does not ask for a task when entries exist', () => {
    render(<RecentActivitySection recent={recentEntries} recentLoading={false} />)
    expect(screen.queryByText(HINT)).toBeNull()
  })

  it('shows the loading state only while loading', () => {
    const { unmount } = render(<RecentActivitySection recent={[]} recentLoading={true} />)
    expect(screen.getByText('Loading activity...')).toBeInTheDocument()
    unmount()
    render(<RecentActivitySection recent={[]} recentLoading={false} />)
    expect(screen.queryByText('Loading activity...')).toBeNull()
  })
})
