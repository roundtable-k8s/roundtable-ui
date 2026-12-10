import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TalkPage } from './Talk'

vi.mock('./Chat', async () => {
  const { useState } = await import('react')
  return { ChatPage: () => { const [v, setV] = useState(''); return <input aria-label="draft" value={v} onChange={e => setV(e.target.value)} /> } }
})
vi.mock('./Dispatch', () => ({ DispatchPage: () => <p>dispatch body</p> }))

describe('TalkPage', () => {
  it('opens on Chat and Dispatch with ?tab=dispatch', () => {
    const { unmount } = render(<MemoryRouter initialEntries={['/talk']}><TalkPage /></MemoryRouter>)
    expect(screen.getByRole('tab', { name: 'Chat' }).getAttribute('aria-selected')).toBe('true')
    unmount()
    render(<MemoryRouter initialEntries={['/talk?tab=dispatch']}><TalkPage /></MemoryRouter>)
    expect(screen.getByRole('tab', { name: 'Dispatch' }).getAttribute('aria-selected')).toBe('true')
  })

  it('keeps the conversation when switching tabs and back', () => {
    render(<MemoryRouter initialEntries={['/talk']}><TalkPage /></MemoryRouter>)
    fireEvent.change(screen.getByLabelText('draft'), { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('tab', { name: 'Dispatch' }))
    expect(screen.getByText('dispatch body')).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: 'Chat' }))
    expect((screen.getByLabelText('draft') as HTMLInputElement).value).toBe('hello')
  })
})
