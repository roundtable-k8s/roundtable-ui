import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { Tabs } from './Tabs'

const tabs = [{ id: 'a', label: 'Alpha' }, { id: 'b', label: 'Beta' }]
function Where() { return <span data-testid="loc">{useLocation().search}</span> }
const setup = (url: string) => render(
  <MemoryRouter initialEntries={[url]}><Tabs tabs={tabs}>{id => <p>panel {id}</p>}</Tabs><Where /></MemoryRouter>)

describe('Tabs', () => {
  it('defaults to the first tab and reads ?tab=', () => {
    setup('/')
    expect(screen.getByRole('tab', { name: 'Alpha' })).toHaveAttribute('aria-selected', 'true')
    setup('/?tab=b')
    expect(screen.getAllByRole('tab', { name: 'Beta' })[1]).toHaveAttribute('aria-selected', 'true')
  })
  it('writes the tab to the URL, keeping other parameters, and moves with arrows', () => {
    setup('/?table=x')
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Alpha' }), { key: 'ArrowRight' })
    expect(screen.getByTestId('loc').textContent).toBe('?table=x&tab=b')
    expect(screen.getByText('panel b')).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Beta' })).toHaveFocus()
    expect(screen.getByRole('tab', { name: 'Alpha' })).toHaveAttribute('tabindex', '-1')
  })
  it('drops the parameters named in clear when the tab changes', () => {
    render(<MemoryRouter initialEntries={['/?table=x&f=1']}><Tabs tabs={tabs} clear={['f']}>{id => <p>panel {id}</p>}</Tabs><Where /></MemoryRouter>)
    fireEvent.click(screen.getByRole('tab', { name: 'Beta' }))
    expect(screen.getByTestId('loc').textContent).toBe('?table=x&tab=b')
  })
})
