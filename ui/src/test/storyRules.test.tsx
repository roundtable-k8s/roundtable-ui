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
  parseExpect,
  parseOptOut,
  visibleContent,
  expectText,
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
      const Story = () => <p>ok</p>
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
    const failures = await checkStory('S', ctx(), ['accessible-name', 'axe', 'visible-content'])
    expect(failures).toEqual([])
  })

  describe('parseOptOut', () => {
    it('accepts a skip with a reason', () => {
      expect(parseOptOut({ skip: ['axe'], reason: 'third-party widget' })).toEqual({
        skip: ['axe'],
        axeSkip: [],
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
      expect(parseOptOut(undefined)).toEqual({ skip: [], axeSkip: [] })
    })
    it('skips one axe rule with axe:<id> and rejects an unknown axe id', () => {
      expect(parseOptOut({ skip: ['axe:nested-interactive'], reason: 'row redesign (#1)' })).toEqual({
        skip: [], axeSkip: ['nested-interactive'], reason: 'row redesign (#1)',
      })
      expect(parseOptOut({ skip: ['axe:no-such-rule'], reason: 'x' }).error).toMatch(/unknown rule/)
    })
    it('visible-content opt-out needs a reason', () => {
      expect(parseOptOut({ skip: ['visible-content'] }).error).toMatch(/reason/)
      expect(parseOptOut({ skip: ['visible-content'], reason: 'renders only a hidden live region' }).skip).toEqual(['visible-content'])
    })
  })

  describe('visible-content', () => {
    it('an empty render fails, naming story and rule', async () => {
      render(<></>)
      expect(visibleContent({ ...ctx(), phase: 'loaded' })).toHaveLength(1)
      const failures = await checkStory('Tag.stories > Null', { ...ctx(), phase: 'loaded' })
      expect(failures).toEqual([
        '"Tag.stories > Null" breaks visible-content: the story renders no visible text and no image; render content or opt out with a reason',
      ])
    })
    it('text inside [hidden] or whitespace only does not count', () => {
      render(<div><span hidden>secret</span> {'  '}</div>)
      expect(visibleContent({ ...ctx(), phase: 'loaded' })).toHaveLength(1)
    })
    it('text or an image passes', () => {
      render(<span>3 tasks</span>)
      expect(visibleContent(ctx())).toEqual([])
      cleanup()
      render(<svg role="img" aria-label="dot" />)
      expect(visibleContent(ctx())).toEqual([])
    })
    it('runs on the loaded state only', () => {
      render(<></>)
      expect(visibleContent({ ...ctx(), phase: 'render' })).toEqual([])
      expect(visibleContent({ ...ctx(), phase: 'play' })).toEqual([])
    })
  })

  describe('expect', () => {
    it('missing expected text fails, naming the text', async () => {
      render(<p>Cost $1.20 for galahad</p>)
      const failures = await checkStory('Page.stories > Loaded', { ...ctx(), phase: 'loaded', expect: ['galahad', '$9.99', /percival/] })
      expect(failures).toHaveLength(2)
      expect(failures[0]).toMatch(/^"Page.stories > Loaded" breaks expect: expected text "\$9.99" not shown/)
      expect(failures[1]).toMatch(/expected text \/percival\/ not shown/)
    })
    it('passes when every string and pattern is shown', () => {
      render(<p>Cost <b>$1.20</b> for galahad</p>)
      expect(expectText({ ...ctx(), phase: 'loaded', expect: ['$1.20 for galahad', /Cost \$\d/] })).toEqual([])
    })
    it('is not checked on the first render or after play', () => {
      render(<p>Loading…</p>)
      expect(expectText({ ...ctx(), phase: 'render', expect: ['galahad'] })).toEqual([])
    })
    it('parseExpect accepts strings and RegExps and rejects anything else', () => {
      expect(parseExpect(['a', /b/])).toEqual({ expect: ['a', /b/] })
      expect(parseExpect(undefined)).toEqual({ expect: [] })
      expect(parseExpect('a').error).toMatch(/list/)
      expect(parseExpect([''] ).error).toMatch(/list/)
      expect(parseExpect([1]).error).toMatch(/list/)
    })
  })
})
