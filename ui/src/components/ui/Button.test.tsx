import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi } from 'vitest'
import { Button, LinkButton, ConfirmDialog, type ButtonSize, type ButtonTone } from './index'
import { buttonClass } from './Button'

describe('Button', () => {
  it('renders type=button, fires onClick and honours disabled', () => {
    const onClick = vi.fn()
    const { rerender } = render(<Button tone="red" onClick={onClick}>Go</Button>)
    const b = screen.getByRole('button', { name: 'Go' })
    expect(b).toHaveAttribute('type', 'button')
    fireEvent.click(b)
    expect(onClick).toHaveBeenCalledTimes(1)
    rerender(<Button tone="red" onClick={onClick} disabled>Go</Button>)
    expect(screen.getByRole('button', { name: 'Go' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Go' }))
    expect(onClick).toHaveBeenCalledTimes(1)
  })
  it('icon size exposes its aria-label as the name', () => {
    render(<Button size="icon" aria-label="x" />)
    expect(screen.getByRole('button', { name: 'x' })).toBeInTheDocument()
  })
  it('LinkButton renders a link', () => {
    render(<MemoryRouter><LinkButton to="/a" tone="gold">Open</LinkButton></MemoryRouter>)
    expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/a')
  })
})

describe('ConfirmDialog', () => {
  const base = { title: 'Sure?', confirmLabel: 'Do it', onCancel: vi.fn(), onConfirm: vi.fn() }
  it('calls confirm and cancel', () => {
    const onConfirm = vi.fn(), onCancel = vi.fn()
    render(<ConfirmDialog {...base} working={false} onConfirm={onConfirm} onCancel={onCancel} testId="d">body</ConfirmDialog>)
    expect(screen.getByTestId('d')).toHaveTextContent('body')
    fireEvent.click(screen.getByRole('button', { name: 'Do it' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
  it('disables both buttons while working', () => {
    render(<ConfirmDialog {...base} working>body</ConfirmDialog>)
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Working…' })).toBeDisabled()
  })
  it('shows the error with role=alert', () => {
    render(<ConfirmDialog {...base} working={false} error="boom">body</ConfirmDialog>)
    expect(screen.getByRole('alert')).toHaveTextContent('boom')
  })
})

// The class spec below is what the look is made of: each tone, size and the base
// row, in the order buttonClass emits them. Tests compare the full token list so a
// dropped, emptied or merged class is caught.
const BASE_TOKENS = [
  'inline-flex', 'items-center', 'rounded-lg', 'border', 'font-medium', 'transition-colors',
  'disabled:opacity-50', 'disabled:cursor-not-allowed', 'focus-visible:outline-none',
  'focus-visible:ring-2', 'focus-visible:ring-roundtable-gold/50',
]
const SIZE_TOKENS: Record<ButtonSize, string[]> = {
  sm: ['gap-1', 'px-2', 'py-1', 'text-xs'],
  md: ['gap-1.5', 'px-3', 'py-1.5', 'text-sm'],
  icon: ['p-2', 'text-sm'],
}
const TONE_TOKENS: Record<ButtonTone, string[]> = {
  gold: ['border-roundtable-gold/30', 'bg-roundtable-gold/10', 'text-roundtable-gold', 'hover:bg-roundtable-gold/20'],
  gray: ['border-roundtable-steel', 'bg-roundtable-navy', 'text-gray-300', 'hover:text-white'],
  red: ['border-red-500/30', 'bg-red-500/10', 'text-red-300', 'hover:bg-red-500/20'],
  green: ['border-green-500/30', 'bg-green-500/10', 'text-green-300', 'hover:bg-green-500/20'],
  solid: ['border-roundtable-gold', 'bg-roundtable-gold', 'text-roundtable-navy', 'hover:bg-roundtable-gold/90'],
  ghost: ['border-transparent', 'text-gray-400', 'hover:text-white'],
  link: ['border-transparent', 'text-roundtable-gold', 'hover:underline'],
  amber: ['border-amber-500/30', 'bg-amber-500/10', 'text-amber-300', 'hover:bg-amber-500/20'],
}
const TONES = Object.keys(TONE_TOKENS) as ButtonTone[]
const SIZES = Object.keys(SIZE_TOKENS) as ButtonSize[]

function expectedTokens(tone: ButtonTone, size: ButtonSize, ...extra: string[]) {
  return [...BASE_TOKENS, ...SIZE_TOKENS[size], ...TONE_TOKENS[tone], ...extra]
}

describe('buttonClass', () => {
  it('defaults to the gray tone at md size, with no stray separator', () => {
    expect(buttonClass()).toBe(expectedTokens('gray', 'md').join(' '))
    expect(buttonClass(undefined, undefined, '')).toBe(expectedTokens('gray', 'md').join(' '))
  })
  it.each(TONES)('emits the full class list for the %s tone', (tone) => {
    expect(buttonClass(tone, 'md').split(' ')).toEqual(expectedTokens(tone, 'md'))
  })
  it.each(SIZES)('emits the full class list for the %s size', (size) => {
    expect(buttonClass('gray', size).split(' ')).toEqual(expectedTokens('gray', size))
  })
  it('appends extra classes after the look', () => {
    expect(buttonClass('red', 'sm', 'mt-2 w-full').split(' ')).toEqual(expectedTokens('red', 'sm', 'mt-2', 'w-full'))
  })
  it('gives every tone a distinct look', () => {
    const looks = new Set(TONES.map((t) => buttonClass(t, 'md')))
    expect(looks.size).toBe(TONES.length)
  })
})

describe('Button tones and sizes', () => {
  it.each(TONES)('renders the %s tone', (tone) => {
    render(<Button tone={tone}>Go</Button>)
    expect(screen.getByRole('button', { name: 'Go' }).className.split(' ')).toEqual(expectedTokens(tone, 'md'))
  })
  it('renders the default look with no tone or size given', () => {
    render(<Button>Go</Button>)
    expect(screen.getByRole('button', { name: 'Go' }).className.split(' ')).toEqual(expectedTokens('gray', 'md'))
  })
  it.each(SIZES)('renders the %s size', (size) => {
    render(<Button size={size}>Go</Button>)
    expect(screen.getByRole('button', { name: 'Go' }).className.split(' ')).toEqual(expectedTokens('gray', size))
  })
})

describe('LinkButton', () => {
  it('adds no-underline and keeps the look when no className is given', () => {
    render(<MemoryRouter><LinkButton to="/a">Open</LinkButton></MemoryRouter>)
    expect(screen.getByRole('link', { name: 'Open' }).className.split(' ')).toEqual(expectedTokens('gray', 'md', 'no-underline'))
  })
  it('keeps the caller className as its own class after no-underline', () => {
    render(<MemoryRouter><LinkButton to="/a" tone="solid" size="sm" className="mr-2">Open</LinkButton></MemoryRouter>)
    expect(screen.getByRole('link', { name: 'Open' }).className.split(' ')).toEqual(expectedTokens('solid', 'sm', 'no-underline', 'mr-2'))
  })
})

describe('ConfirmDialog tone', () => {
  const base = { title: 'Sure?', confirmLabel: 'Do it', onCancel: vi.fn(), onConfirm: vi.fn() }
  it('uses the gold tone for the confirm button by default', () => {
    render(<ConfirmDialog {...base} working={false}>body</ConfirmDialog>)
    expect(screen.getByRole('button', { name: 'Do it' }).className.split(' ')).toEqual(expectedTokens('gold', 'md'))
    expect(screen.getByRole('button', { name: 'Cancel' }).className.split(' ')).toEqual(expectedTokens('gray', 'md'))
  })
  it('uses the given tone for the confirm button', () => {
    render(<ConfirmDialog {...base} tone="red" working={false}>body</ConfirmDialog>)
    expect(screen.getByRole('button', { name: 'Do it' }).className.split(' ')).toEqual(expectedTokens('red', 'md'))
  })
})
