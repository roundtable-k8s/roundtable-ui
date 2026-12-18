import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MissionResultsView } from './MissionResults'
import { resultChains } from '../lib/missionResults'

const oneStep = {
  mission: 'm1',
  phase: 'CleaningUp',
  plan: { chains: ['answer'] },
  chains: {
    answer: {
      output: '## Verdict\n\nThe **ingress** is safe.',
      steps: [{ name: 'ask', output: '## Verdict\n\nThe **ingress** is safe.\n' }],
    },
  },
}

describe('MissionResultsView', () => {
  it('shows a one-step answer once, as Markdown, with no JSON until Raw results is opened', async () => {
    render(<MissionResultsView data={oneStep} />)
    expect(screen.getByRole('heading', { name: 'Verdict' })).toBeInTheDocument()
    expect(screen.getAllByText('ingress')).toHaveLength(1)
    expect(screen.getByText('ingress').tagName).toBe('STRONG')
    expect(screen.queryByText(/"phase"/)).not.toBeInTheDocument()
    expect(screen.queryByText(/CleaningUp/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Step ask output/ })).not.toBeInTheDocument()

    const raw = screen.getByRole('button', { name: 'Raw results' })
    expect(raw).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(raw)
    expect(screen.getByText(/"phase": "CleaningUp"/)).toBeInTheDocument()
  })

  it('shows a failed step error without expanding anything', () => {
    render(<MissionResultsView data={{ chains: { review: { output: '', steps: [
      { name: 'lint', output: 'lint ok' },
      { name: 'test', error: 'exit status 1: 3 tests failed' },
    ] } } }} />)
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('test failed:')
    expect(alert).toHaveTextContent('exit status 1: 3 tests failed')
    expect(screen.getByText('No output.')).toBeInTheDocument()
    expect(screen.queryByText('lint ok')).not.toBeInTheDocument()
  })

  it('keeps other step outputs collapsed until asked for', async () => {
    render(<MissionResultsView data={{ chains: { c: { output: 'final', steps: [{ name: 'draft', output: 'first draft' }, { name: 'edit', output: 'final' }] } } }} />)
    expect(screen.queryByText('first draft')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Step edit output/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Step draft output/ }))
    expect(screen.getByText('first draft')).toBeInTheDocument()
  })

  it('gives each chain a heading when there are several', () => {
    render(<MissionResultsView data={{ chains: { scan: { output: 'scan done' }, fix: { output: 'fix done' } } }} />)
    expect(screen.getByRole('heading', { name: 'scan' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'fix' })).toBeInTheDocument()
    expect(within(screen.getByRole('heading', { name: 'fix' }).parentElement!).getByText('fix done')).toBeInTheDocument()
  })

  it('has no chain heading for a single chain', () => {
    render(<MissionResultsView data={{ chains: { scan: { output: 'scan done' } } }} />)
    expect(screen.queryByRole('heading', { name: 'scan' })).not.toBeInTheDocument()
  })

  it('says so when the document has no chains, and still offers the raw JSON', () => {
    render(<MissionResultsView data={{ summary: 'x' }} />)
    expect(screen.getByText('No chain output in the results.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Raw results' })).toBeInTheDocument()
  })

  it('leaves out a step that repeats the answer, even when only whitespace differs', () => {
    render(<MissionResultsView data={{ chains: { c: { output: 'final\n', steps: [{ name: 'edit', output: 'final' }] } } }} />)
    expect(screen.queryByRole('button', { name: /Step edit output/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'c steps' })).not.toBeInTheDocument()
  })

  it('still shows the error of a step that repeats the answer', () => {
    render(<MissionResultsView data={{ chains: { c: { output: 'final', steps: [{ name: 'edit', output: 'final', error: 'boom' }] } } }} />)
    expect(screen.getByRole('alert')).toHaveTextContent('edit failed:')
    expect(screen.getByRole('alert')).toHaveTextContent('boom')
  })

  it('lists only steps with output or an error, under the chain name, and no list when there are none', () => {
    const { unmount } = render(<MissionResultsView data={{ chains: { c: { output: 'x', steps: [{ name: 'quiet' }, { name: 'draft', output: 'first draft' }] } } }} />)
    const list = screen.getByRole('list', { name: 'c steps' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(1)
    expect(within(list).getByRole('button', { name: /Step draft output/ })).toBeInTheDocument()
    unmount()
    render(<MissionResultsView data={{ chains: { c: { output: 'x', steps: [{ name: 'quiet' }] } } }} />)
    expect(screen.queryByRole('list', { name: 'c steps' })).not.toBeInTheDocument()
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
  })

  it('gives every step row its own React key', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      render(<MissionResultsView data={{ chains: { c: { output: 'x', steps: [{ name: 'a', output: 'one' }, { name: 'b', output: 'two' }] } } }} />)
      expect(errors.mock.calls.map(c => String(c[0])).join('\n')).not.toMatch(/same key/)
    } finally {
      errors.mockRestore()
    }
  })

  it('does not render HTML in an answer', () => {
    render(<MissionResultsView data={{ chains: { c: { output: 'hi <img src=x onerror=alert(1)> there' } } }} />)
    expect(document.querySelector('img')).toBeNull()
  })
})

describe('resultChains', () => {
  it('reads odd shapes without throwing', () => {
    expect(resultChains(null)).toEqual([])
    expect(resultChains({ chains: [] })).toEqual([])
    expect(resultChains({ chains: { a: null } })).toEqual([{ name: 'a', output: undefined, steps: [] }])
    expect(resultChains({ chains: { a: { output: { k: 1 }, steps: [{}, { name: 's', error: '  ' }] } } })).toEqual([
      { name: 'a', output: '{\n  "k": 1\n}', steps: [{ name: 'step 1', output: undefined, error: undefined }, { name: 's', output: undefined, error: undefined }] },
    ])
  })
})
