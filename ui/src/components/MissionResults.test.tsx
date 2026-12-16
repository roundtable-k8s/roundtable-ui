import { describe, it, expect } from 'vitest'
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
