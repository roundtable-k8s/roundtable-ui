import { createRef } from 'react'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Field, SelectInput, TextArea, TextInput, inputClass } from './Form'

// inputClass is a pure mapping from options to Tailwind classes; the class string is its output.
describe('inputClass', () => {
  it('returns the default class string for no options', () => {
    expect(inputClass()).toBe('w-full px-3 py-2 bg-roundtable-navy border border-roundtable-steel rounded-lg text-white placeholder-gray-400 focus:outline-none focus:border-roundtable-gold/50')
  })

  it('uses the red border when invalid', () => {
    expect(inputClass({ invalid: true })).toBe('w-full px-3 py-2 bg-roundtable-navy border border-red-500/60 rounded-lg text-white placeholder-gray-400 focus:outline-none focus:border-roundtable-gold/50')
    expect(inputClass({ invalid: false })).toBe(inputClass())
  })

  it('uses the indigo border and focus for the indigo tone', () => {
    expect(inputClass({ tone: 'indigo' })).toBe('w-full px-3 py-2 bg-roundtable-navy border border-indigo-400/60 rounded-lg text-white placeholder-gray-400 focus:outline-none focus:border-indigo-500/50')
    expect(inputClass({ tone: 'default' })).toBe(inputClass())
  })

  it('adds text-sm only for the sm size', () => {
    expect(inputClass({ size: 'sm' })).toBe(`${inputClass()} text-sm`)
    expect(inputClass({ size: 'md' })).toBe(inputClass())
  })
})

describe('Field', () => {
  it('styles the label as xs gray-400 by default', () => {
    render(<Field id="a" label="A"><TextInput id="a" /></Field>)
    expect(screen.getByText('A')).toHaveClass('block', 'text-xs', 'font-medium', 'text-gray-400', 'mb-1')
    expect(screen.getByText('A')).not.toHaveClass('text-sm')
  })

  it('styles the label as sm gray-300 for size sm', () => {
    render(<Field id="b" label="B" size="sm"><TextInput id="b" /></Field>)
    expect(screen.getByText('B')).toHaveClass('block', 'text-sm', 'text-gray-300', 'mb-1')
    expect(screen.getByText('B')).not.toHaveClass('text-xs')
    expect(screen.getByText('B')).not.toHaveClass('text-gray-400')
  })

  it('points the label at the control and shows no alert when there is no error', () => {
    render(<Field id="c" label="C"><TextInput id="c" /></Field>)
    expect(screen.getByLabelText('C')).toHaveAttribute('id', 'c')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows the hint without an error', () => {
    render(<Field id="a" label="A" hint="a hint"><TextInput id="a" /></Field>)
    expect(screen.getByText('a hint')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('hides the hint while an error shows, as an alert with the error id', () => {
    render(<Field id="a" label="A" hint="a hint" error="bad"><TextInput id="a" error="bad" /></Field>)
    expect(screen.queryByText('a hint')).toBeNull()
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('bad')
    expect(alert).toHaveAttribute('id', 'a-error')
    expect(alert).toHaveAttribute('data-testid', 'error-a')
  })

  it('honours an errorId override', () => {
    render(<Field id="a" label="A" error="bad" errorId="wiz-err-a"><TextInput id="a" error="bad" errorId="wiz-err-a" /></Field>)
    expect(screen.getByRole('alert')).toHaveAttribute('id', 'wiz-err-a')
    expect(screen.getByLabelText('A')).toHaveAttribute('aria-describedby', 'wiz-err-a')
  })
})

describe('controls', () => {
  it('set aria-invalid and aria-describedby only when there is an error', () => {
    render(<>
      <TextInput id="t" aria-label="t" error="x" />
      <TextArea id="ta" aria-label="ta" error="x" />
      <SelectInput id="s" aria-label="s" error="x"><option>one</option></SelectInput>
      <TextInput id="ok" aria-label="ok" />
    </>)
    for (const [label, id] of [['t', 't'], ['ta', 'ta'], ['s', 's']]) {
      expect(screen.getByLabelText(label)).toHaveAttribute('aria-invalid', 'true')
      expect(screen.getByLabelText(label)).toHaveAttribute('aria-describedby', `${id}-error`)
    }
    expect(screen.getByLabelText('ok')).not.toHaveAttribute('aria-invalid')
    expect(screen.getByLabelText('ok')).not.toHaveAttribute('aria-describedby')
  })

  it('renders exactly the input class when no error or className is given, with no stray text', () => {
    render(<>
      <TextInput aria-label="t" />
      <TextArea aria-label="ta" />
      <SelectInput aria-label="s"><option>one</option></SelectInput>
    </>)
    for (const label of ['t', 'ta', 's']) {
      expect(screen.getByLabelText(label).className).toBe(inputClass())
    }
  })

  it('marks every control red only when it has an error', () => {
    render(<>
      <TextInput aria-label="t" error="x" />
      <TextArea aria-label="ta" error="x" />
      <SelectInput aria-label="s" error="x"><option>one</option></SelectInput>
      <TextInput aria-label="t-empty" error="" />
      <TextArea aria-label="ta-empty" error="" />
      <SelectInput aria-label="s-empty" error=""><option>one</option></SelectInput>
    </>)
    for (const label of ['t', 'ta', 's']) {
      expect(screen.getByLabelText(label).className).toBe(inputClass({ invalid: true }))
    }
    for (const label of ['t-empty', 'ta-empty', 's-empty']) {
      expect(screen.getByLabelText(label).className).toBe(inputClass())
    }
  })

  it('appends the className after the input class, separated by one space', () => {
    render(<>
      <TextInput aria-label="t" className="font-mono" />
      <TextArea aria-label="ta" className="font-mono" />
      <SelectInput aria-label="s" className="font-mono"><option>one</option></SelectInput>
    </>)
    for (const label of ['t', 'ta', 's']) {
      expect(screen.getByLabelText(label).className).toBe(`${inputClass()} font-mono`)
    }
  })

  it('forwards tone and size to the class string', () => {
    render(<>
      <TextInput aria-label="t" tone="indigo" size="sm" />
      <TextArea aria-label="ta" tone="indigo" size="sm" />
      <SelectInput aria-label="s" tone="indigo" size="sm"><option>one</option></SelectInput>
    </>)
    for (const label of ['t', 'ta', 's']) {
      expect(screen.getByLabelText(label).className).toBe(inputClass({ tone: 'indigo', size: 'sm' }))
    }
  })

  it('forward refs and merge className', () => {
    const ref = createRef<HTMLInputElement>()
    render(<TextInput ref={ref} aria-label="r" className="font-mono" />)
    expect(ref.current).toBe(screen.getByLabelText('r'))
    expect(ref.current?.className).toContain('font-mono')
  })
})
