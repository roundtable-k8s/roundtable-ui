import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigationType } from 'react-router-dom'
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

const tab = (name: string) => screen.getByRole('tab', { name })
const press = (el: HTMLElement, key: string) => fireEvent.keyDown(el, { key })
const search = () => screen.getByTestId('loc').textContent

describe('Tabs keyboard', () => {
  it('ArrowLeft moves to the previous tab', () => {
    setup('/?tab=b')
    press(tab('Beta'), 'ArrowLeft')
    expect(search()).toBe('?tab=a')
    expect(screen.getByText('panel a')).toBeTruthy()
  })
  it('ArrowLeft from the first tab wraps to the last', () => {
    setup('/')
    press(tab('Alpha'), 'ArrowLeft')
    expect(search()).toBe('?tab=b')
  })
  it('ArrowRight from the last tab wraps to the first', () => {
    setup('/?tab=b')
    press(tab('Beta'), 'ArrowRight')
    expect(search()).toBe('?tab=a')
  })
  it('Home selects the first tab', () => {
    setup('/?tab=b')
    press(tab('Beta'), 'Home')
    expect(search()).toBe('?tab=a')
  })
  it('End selects the last tab', () => {
    setup('/')
    press(tab('Alpha'), 'End')
    expect(search()).toBe('?tab=b')
  })
  it('Home on the first tab still selects it and stops the key', () => {
    setup('/?table=x')
    expect(press(tab('Alpha'), 'Home')).toBe(false)
    expect(search()).toBe('?table=x&tab=a')
  })
  it('other keys do nothing and are not prevented', () => {
    setup('/?table=x')
    expect(press(tab('Alpha'), 'x')).toBe(true)
    expect(search()).toBe('?table=x')
    expect(screen.getByText('panel a')).toBeTruthy()
  })
  it('arrow keys are prevented so the page does not scroll', () => {
    setup('/')
    expect(press(tab('Alpha'), 'ArrowRight')).toBe(false)
  })
  it('a tab change replaces the history entry instead of pushing one', () => {
    function Nav() { return <span data-testid="nav">{useNavigationType()}</span> }
    render(<MemoryRouter initialEntries={['/']}><Tabs tabs={tabs}>{id => <p>panel {id}</p>}</Tabs><Nav /></MemoryRouter>)
    fireEvent.click(tab('Beta'))
    expect(screen.getByTestId('nav').textContent).toBe('REPLACE')
  })
})

describe('Tabs wiring', () => {
  it('links the selected tab and its panel both ways by id', () => {
    setup('/?tab=b')
    const selected = tab('Beta')
    const panel = document.getElementById(selected.getAttribute('aria-controls') ?? '')
    expect(panel).not.toBeNull()
    expect(panel).toHaveAttribute('role', 'tabpanel')
    expect(panel).toHaveTextContent('panel b')
    expect(panel!.getAttribute('aria-labelledby')).toBe(selected.id)
    expect(document.getElementById(selected.id)).toBe(selected)
  })
  it('gives every tab a distinct id that ends with its own id, across two tab strips', () => {
    render(
      <MemoryRouter>
        <Tabs tabs={tabs}>{id => <p>one {id}</p>}</Tabs>
        <Tabs tabs={tabs}>{id => <p>two {id}</p>}</Tabs>
      </MemoryRouter>)
    const all = screen.getAllByRole('tab')
    expect(new Set(all.map(t => t.id)).size).toBe(4)
    for (const t of all) expect(t.id).toMatch(/-(a|b)-tab$/)
  })
  it('with no tabs renders an empty selection without throwing', () => {
    const seen = vi.fn()
    render(<MemoryRouter><Tabs tabs={[]}>{id => { seen(id); return <output>none</output> }}</Tabs></MemoryRouter>)
    expect(seen).toHaveBeenLastCalledWith('')
    expect(screen.queryAllByRole('tab')).toHaveLength(0)
  })
})
