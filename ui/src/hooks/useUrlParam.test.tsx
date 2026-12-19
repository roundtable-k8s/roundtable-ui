import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useSearchParams } from 'react-router-dom'
import { useUrlParam } from './useUrlParam'

function DynamicProbe({ name, def, allowed }: { name: string; def: string; allowed?: readonly string[] }) {
  const [v, set] = useUrlParam(name, def, allowed)
  const [, setSp] = useSearchParams()
  const loc = useLocation()
  return (
    <div>
      <span data-testid="v">{v}</span>
      <span data-testid="loc">{loc.search}</span>
      <button onClick={() => set('x')}>set</button>
      <button
        onClick={() =>
          setSp((prev) => {
            const p = new URLSearchParams(prev)
            p.set('table', 'prod')
            return p
          })
        }
      >
        table
      </button>
    </div>
  )
}

function RoutedProbe(props: { name: string; def: string; allowed?: readonly string[] }) {
  return (
    <MemoryRouter initialEntries={['/p?f=x']}>
      <DynamicProbe {...props} />
    </MemoryRouter>
  )
}

function Probe({ allowed }: { allowed?: readonly string[] }) {
  const [v, set] = useUrlParam('f', 'all', allowed)
  const loc = useLocation()
  return (
    <div>
      <span data-testid="v">{v}</span>
      <span data-testid="loc">{loc.search}</span>
      <button onClick={() => set('x')}>x</button>
      <button onClick={() => set('all')}>all</button>
    </div>
  )
}

const renderAt = (url: string, allowed?: readonly string[]) =>
  render(<MemoryRouter initialEntries={[url]}><Probe allowed={allowed} /></MemoryRouter>)

describe('useUrlParam', () => {
  it('returns the default when the param is absent', () => {
    renderAt('/p')
    expect(screen.getByTestId('v')).toHaveTextContent('all')
  })

  it('reads the value from the URL', () => {
    renderAt('/p?f=y')
    expect(screen.getByTestId('v')).toHaveTextContent('y')
  })

  it('sets the param, keeps others and removes it at the default', async () => {
    renderAt('/p?table=dev')
    await userEvent.click(screen.getByText('x'))
    expect(screen.getByTestId('loc').textContent).toBe('?table=dev&f=x')
    await userEvent.click(screen.getByText('all'))
    expect(screen.getByTestId('loc').textContent).toBe('?table=dev')
  })

  it('falls back to the default for a value outside allowed', () => {
    renderAt('/p?f=bogus', ['all', 'x'])
    expect(screen.getByTestId('v')).toHaveTextContent('all')
  })

  it('uses a new default when defaultValue changes', () => {
    const { rerender } = render(<RoutedProbe name="g" def="a" />)
    expect(screen.getByTestId('v')).toHaveTextContent('a')
    rerender(<RoutedProbe name="g" def="b" />)
    expect(screen.getByTestId('v')).toHaveTextContent('b')
  })

  it('applies a new allowed list when it changes', () => {
    const { rerender } = render(<RoutedProbe name="f" def="all" allowed={['all']} />)
    expect(screen.getByTestId('v')).toHaveTextContent('all')
    rerender(<RoutedProbe name="f" def="all" allowed={['all', 'x']} />)
    expect(screen.getByTestId('v')).toHaveTextContent('x')
  })

  it('writes to the new name when name changes', async () => {
    const { rerender } = render(<RoutedProbe name="f" def="all" />)
    rerender(<RoutedProbe name="g" def="all" />)
    await userEvent.click(screen.getByText('set'))
    expect(screen.getByTestId('loc').textContent).toBe('?f=x&g=x')
  })

  it('keeps params changed elsewhere after mount when setting', async () => {
    render(<RoutedProbe name="f" def="all" />)
    await userEvent.click(screen.getByText('table'))
    expect(screen.getByTestId('loc').textContent).toBe('?f=x&table=prod')
    await userEvent.click(screen.getByText('set'))
    expect(screen.getByTestId('loc').textContent).toBe('?f=x&table=prod')
  })
})
