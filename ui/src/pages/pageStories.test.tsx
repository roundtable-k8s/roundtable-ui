import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { composeStories, setProjectAnnotations } from '@storybook/react'
import * as previewModule from '../../.storybook/preview'
import { takeUnstubbedRequests } from '../test/storyFetch'
import { NOW, LONG_NAME } from '../test/fixtures/pageApi'
import * as Chains from './Chains.stories'
import * as Missions from './Missions.stories'
import * as MissionDetail from './MissionDetail.stories'
import * as Schedules from './Schedules.stories'
import * as ScheduleDetail from './ScheduleDetail.stories'
import * as Triggers from './Triggers.stories'
import * as Queues from './Queues.stories'
import * as FailedTasks from './FailedTasks.stories'
import * as Runs from './Runs.stories'

// The story smoke test checks the first render; this one waits for the stubbed
// replies and checks each page shows the fixture fleet (Loaded) or its 502 (Error).

setProjectAnnotations(previewModule.default as never)
afterEach(() => cleanup())

type Mod = Parameters<typeof composeStories>[0]
const pages: [string, Mod, string | RegExp][] = [
  ['Chains', Chains as Mod, 'pr-pipeline'],
  ['Missions', Missions as Mod, 'harden-ingress'],
  ['MissionDetail', MissionDetail as Mod, 'Audit every ingress for TLS and auth, and open fixes for anything exposed.'],
  ['Schedules', Schedules as Mod, 'morning-briefing'],
  ['ScheduleDetail', ScheduleDetail as Mod, /task timed out after 30m/],
  ['Triggers', Triggers as Mod, 'pr-opened'],
  ['Queues', Queues as Mod, 'galahad'],
  ['FailedTasks', FailedTasks as Mod, /delivered 5 times without an ack/],
  ['Runs', Runs as Mod, 'pickup-roundtable-ui-731'],
]

describe.each(pages)('Pages/%s stories', (_name, mod, text) => {
  const stories = composeStories(mod) as Record<string, React.ComponentType>

  it('Loaded shows the fixture fleet without unstubbed requests or errors', async () => {
    takeUnstubbedRequests()
    const errors: string[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((...a) => { errors.push(a.map(String).join(' ')) })
    try {
      const { Loaded } = stories
      render(<Loaded />)
      expect((await screen.findAllByText(text, {}, { timeout: 3000 })).length).toBeGreaterThan(0)
      expect(Date.now()).toBe(NOW)
    } finally {
      spy.mockRestore()
    }
    expect(takeUnstubbedRequests()).toEqual([])
    expect(errors).toEqual([])
  })

  it('Error shows the 502', async () => {
    takeUnstubbedRequests()
    const { Error: ErrorStory } = stories
    render(<ErrorStory />)
    expect((await screen.findAllByText(/502|bad gateway/i, {}, { timeout: 3000 })).length).toBeGreaterThan(0)
    expect(takeUnstubbedRequests()).toEqual([])
  })
})

it('the story clock is restored when a page story unmounts', () => {
  const { Loaded } = composeStories(Runs as Mod) as Record<string, React.ComponentType>
  const { unmount } = render(<Loaded />)
  expect(Date.now()).toBe(NOW)
  unmount()
  expect(Date.now()).not.toBe(NOW)
})

it('the fixture fleet has a long knight name', () => {
  expect(LONG_NAME.length).toBeGreaterThan(40)
})
