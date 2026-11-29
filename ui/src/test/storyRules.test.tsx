import { describe, it, expect, afterEach } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import {
  accessibleName,
  axeRule,
  checkStory,
  imgAlt,
  noConsole,
  noNestedInteractive,
  noNetwork,
  noPlaceholderText,
  parseOptOut,
} from './storyRules'
import { noNetwork as noNetworkDecorator, stubFetch, takeUnstubbedRequests } from './storyFetch'

const ctx = (consoleMessages: string[] = []) => ({ root: document.body, consoleMessages })

afterEach(() => cleanup())

describe('storyRules', () => {
  it('a story that fetches an unstubbed URL fails no-network, naming story and rule', async () => {
    takeUnstubbedRequests()
    const real = window.fetch
    window.fetch = (() => { throw new Error('should not be called') }) as typeof fetch
    try {
      const Story = () => <p />
      render(noNetworkDecorator(Story as never, { id: 'net--calls' } as never) as never)
      await expect(window.fetch('/api/nope?x=1')).rejects.toThrow(/unstubbed request to \/api\/nope/)
      const failures = await checkStory('Net.stories > Calls', { ...ctx(), unstubbedRequests: takeUnstubbedRequests })
      expect(failures).toEqual(['"Net.stories > Calls" breaks no-network: unstubbed request to /api/nope; stub it with stubFetch'])
    } finally {
      window.fetch = real
    }
  })

  it('a stubbed request passes no-network', async () => {
    takeUnstubbedRequests()
    const real = window.fetch
    try {
      const Story = () => <p />
      render(stubFetch({ '/api/ok': { json: { a: 1 } } })(Story as never, {} as never) as never)
      const res = await window.fetch('/api/ok')
      expect(await res.json()).toEqual({ a: 1 })
      expect(await noNetwork({ ...ctx(), unstubbedRequests: takeUnstubbedRequests })).toEqual([])
    } finally {
      window.fetch = real
    }
  })

  it('an icon-only button without a name fails accessible-name, naming story and rule', async () => {
    render(
      <button type="button">
        <svg aria-hidden="true" />
      </button>,
    )
    expect(accessibleName(ctx())).toHaveLength(1)
    const failures = await checkStory('Icon.stories > Bare', ctx())
    expect(failures.some((f) => f.startsWith('"Icon.stories > Bare" breaks accessible-name:'))).toBe(true)
  })

  it('an icon-only button with aria-label passes', () => {
    render(
      <button type="button" aria-label="Close">
        <svg aria-hidden="true" />
      </button>,
    )
    expect(accessibleName(ctx())).toEqual([])
  })

  it('a logged React warning fails no-console, naming story and rule', async () => {
    render(<p>ok</p>)
    const msg = 'Warning: Each child in a list should have a unique "key" prop.'
    expect(noConsole(ctx([msg]))).toEqual([msg])
    expect(await checkStory('List.stories > Default', ctx([msg]))).toEqual([
      `"List.stories > Default" breaks no-console: ${msg}`,
    ])
  })

  it('axe reports violations and passes clean markup', async () => {
    render(<input type="text" />)
    expect((await axeRule(ctx())).join()).toMatch(/label/)
    cleanup()
    render(<label>Name <input type="text" /></label>)
    expect(await axeRule(ctx())).toEqual([])
  })

  it('no-nested-interactive flags a button inside a link', () => {
    render(
      <a href="/x">
        Go <button type="button">x</button>
      </a>,
    )
    expect(noNestedInteractive(ctx())).toHaveLength(1)
  })

  it.each(['undefined', 'null', 'NaN', '[object Object]', 'Invalid Date'])('no-placeholder-text flags %s', (t) => {
    render(<span>Started {t}</span>)
    expect(noPlaceholderText(ctx())).toHaveLength(1)
  })

  it('no-placeholder-text ignores words that only contain a placeholder', () => {
    render(<span>nullable undefinedness Nancy</span>)
    expect(noPlaceholderText(ctx())).toEqual([])
  })

  it('img-alt flags an img without alt and accepts alt=""', () => {
    render(
      <>
        <img src="a.png" />
        <img src="b.png" alt="" />
      </>,
    )
    expect(imgAlt(ctx())).toHaveLength(1)
  })

  it('skipped rules do not run', async () => {
    render(<button type="button" />)
    const failures = await checkStory('S', ctx(), ['accessible-name', 'axe'])
    expect(failures).toEqual([])
  })

  describe('parseOptOut', () => {
    it('accepts a skip with a reason', () => {
      expect(parseOptOut({ skip: ['axe'], reason: 'third-party widget' })).toEqual({
        skip: ['axe'],
        reason: 'third-party widget',
      })
    })
    it('requires a reason', () => {
      expect(parseOptOut({ skip: ['axe'] }).error).toMatch(/reason/)
      expect(parseOptOut({ skip: ['axe'], reason: '  ' }).error).toMatch(/reason/)
    })
    it('rejects unknown rules', () => {
      expect(parseOptOut({ skip: ['nope'], reason: 'x' }).error).toMatch(/unknown rule/)
    })
    it('no parameter means nothing skipped', () => {
      expect(parseOptOut(undefined)).toEqual({ skip: [] })
    })
  })
})
