import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { StepDAG } from './StepDag'
import type { ChainStep } from '../../lib/types'

// Branches Chains.test.tsx leaves unasserted: column layout from dependsOn,
// the edges, the border colour per phase, the running halo, the retry, loop
// and fan-out labels and the struck-through skipped step with its reason.

const step = (name: string, over: Partial<ChainStep> = {}): ChainStep => ({
  name, knight: 'galahad', domain: 'docs', phase: 'Pending', startTime: null, completionTime: null,
  result: null, dependsOn: null, retryCount: 0, ...over,
})

function node(container: HTMLElement, name: string) {
  const label = Array.from(container.querySelectorAll('text')).find(t => t.textContent?.endsWith(` ${name}`))
  if (!label) throw new Error(`no node ${name}`)
  const g = label.parentElement!
  const box = g.querySelector('rect[fill="#1e293b"]')!
  const texts = g.querySelectorAll('text')
  return {
    g, box, label,
    x: Number(box.getAttribute('x')), y: Number(box.getAttribute('y')),
    stroke: box.getAttribute('stroke'),
    status: texts[2].textContent,
    halo: g.querySelector('rect[fill="none"]'),
  }
}

describe('StepDAG', () => {
  it('places each step one column right of its deepest dependency and draws one edge per dependency', () => {
    const { container } = render(<StepDAG currentStep="" steps={[
      step('fetch'), step('lint'),
      step('build', { dependsOn: ['fetch'] }),
      step('ship', { dependsOn: ['build', 'lint'] }),
    ]} />)
    const [fetch, lint, build, ship] = ['fetch', 'lint', 'build', 'ship'].map(n => node(container, n))
    // Columns are 180 wide with a 60 gap, after 20 padding; rows 64 high with a 20 gap.
    expect([fetch.x, lint.x, build.x, ship.x]).toEqual([20, 20, 260, 500])
    expect([fetch.y, lint.y]).toEqual([20, 104])
    expect(container.querySelectorAll('line')).toHaveLength(3)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('width')).toBe(String(20 * 2 + 3 * 180 + 2 * 60))
    expect(svg.getAttribute('height')).toBe(String(20 * 2 + 2 * 64 + 20))
    // The fetch → build edge runs from fetch's right side to build's left side.
    const edge = Array.from(container.querySelectorAll('line')).find(l => l.getAttribute('x2') === '260' && l.getAttribute('y1') === '52')!
    expect(edge.getAttribute('x1')).toBe('200')
  })

  it.each([
    ['Succeeded', '#22c55e'],
    ['Completed', '#22c55e'],
    ['Failed', '#ef4444'],
    ['PartiallySucceeded', '#eab308'],
    ['Running', '#3b82f6'],
    ['Pending', '#4b5563'],
  ])('borders a %s step in %s', (phase, color) => {
    const { container } = render(<StepDAG currentStep="" steps={[step('a', { phase })]} />)
    expect(node(container, 'a').stroke).toBe(color)
  })

  it('pulses the running step and the current step only', () => {
    const { container } = render(<StepDAG currentStep="next" steps={[
      step('run', { phase: 'Running' }), step('next'), step('idle'),
    ]} />)
    expect(node(container, 'run').halo).not.toBeNull()
    expect(node(container, 'next').halo).not.toBeNull()
    expect(node(container, 'next').stroke).toBe('#3b82f6')
    expect(node(container, 'idle').halo).toBeNull()
  })

  it('labels retries, the loop round and fan-out progress', () => {
    const { container } = render(<StepDAG currentStep="" steps={[
      step('flaky', { phase: 'Failed', retryCount: 2 }),
      step('first', { phase: 'Succeeded' }),
      step('fix', { phase: 'Running', loop: { iteration: 2, maxIterations: 5 } as ChainStep['loop'] }),
      step('each', { phase: 'Running', fanOut: { total: 4, pending: 1, running: 1, succeeded: 2, failed: 0, skipped: 0, items: [] } as ChainStep['fanOut'] }),
    ]} />)
    expect(node(container, 'flaky').status).toBe('Failed (retry 2)')
    expect(node(container, 'first').status).toBe('Succeeded')
    expect(node(container, 'fix').status).toBe('Running · round 2/5')
    expect(node(container, 'each').status).toBe('Running · 2/4 done')
  })

  it('strikes through a skipped step and gives the reason', () => {
    const { container } = render(<StepDAG currentStep="" steps={[
      step('publish', { phase: 'Skipped', skipReason: 'WhenFalse', when: 'ok == true' }),
      step('other', { phase: 'Succeeded' }),
    ]} />)
    const skipped = node(container, 'publish')
    expect(skipped.label.getAttribute('text-decoration')).toBe('line-through')
    expect(skipped.g.querySelector('title')?.textContent).toBe('Skipped: when evaluated to false: ok == true')
    const other = node(container, 'other')
    expect(other.label.getAttribute('text-decoration')).toBe('none')
    expect(other.g.querySelector('title')).toBeNull()
  })
})
