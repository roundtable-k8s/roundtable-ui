import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { LivePage } from './Live'

vi.mock('./Running', () => ({ RunningPage: () => <p>running panel</p>, RUNNING_PARAMS: ['knight', 'chain', 'status', 'task'] }))
vi.mock('./MessageFlow', () => ({ MessageFlowPage: () => <p>flow panel</p> }))

function Where() { return <span data-testid="loc">{useLocation().search}</span> }
const setup = (url: string) => render(<MemoryRouter initialEntries={[url]}><LivePage /><Where /></MemoryRouter>)

describe('LivePage', () => {
  it('opens on Running by default and on Message Flow with ?tab=flow', () => {
    setup('/live?task=t1')
    expect(screen.getByText('running panel')).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Running' })).toHaveAttribute('aria-selected', 'true')
  })
  it('opens the Flow tab from ?tab=flow', () => {
    setup('/live?tab=flow')
    expect(screen.getByText('flow panel')).toBeTruthy()
  })
  it('keeps ?table= but drops Running filters when switching tabs', async () => {
    setup('/live?table=x&knight=galahad&status=lost')
    await userEvent.click(screen.getByRole('tab', { name: 'Message Flow' }))
    expect(screen.getByTestId('loc').textContent).toBe('?table=x&tab=flow')
    expect(screen.getByText('flow panel')).toBeTruthy()
  })
})
