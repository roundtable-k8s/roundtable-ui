import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { composeStories, setProjectAnnotations } from '@storybook/react'
import * as previewModule from '../../.storybook/preview'
import { takeUnstubbedRequests } from '../test/storyFetch'
import { PAGE_NOW, LONG_NAME } from '../test/fixtures/pageApi'
import * as Chains from './Chains.stories'
import * as Missions from './Missions.stories'
import * as MissionDetail from './MissionDetail.stories'
import * as Schedules from './Schedules.stories'
import * as ScheduleDetail from './ScheduleDetail.stories'
import * as Triggers from './Triggers.stories'
import * as Queues from './Queues.stories'
import * as FailedTasks from './FailedTasks.stories'
import * as Runs from './Runs.stories'
import * as MissionWizard from './MissionWizard.stories'
import * as ScheduleForm from './ScheduleForm.stories'
import * as Dispatch from './Dispatch.stories'
import * as Talk from './Talk.stories'
import * as Sessions from './Sessions.stories'
import * as Chat from './Chat.stories'
import * as Live from './Live.stories'

// React Flow (the Live page) measures nodes with ResizeObserver, which jsdom lacks
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

// The story smoke test checks the first render; this one waits for the stubbed
// replies and checks each page shows the fixture fleet (Loaded) or its 502 JSON error (Error).

setProjectAnnotations(previewModule.default as never)
afterEach(() => cleanup())

type Mod = Parameters<typeof composeStories>[0]
// MissionWizard is a dialog that shows no fetch error up front, so its Error story just renders.
const NO_502 = new Set(['MissionWizard'])
const pages: [string, Mod, string | RegExp][] = [
  ['Chains', Chains as Mod, 'pr-pipeline'],
  ['Missions', Missions as Mod, 'harden-ingress'],
  ['MissionDetail', MissionDetail as Mod, 'Audit and tighten the ingress rules of every public service.'],
  ['Schedules', Schedules as Mod, 'nightly-security-brief'],
  ['ScheduleDetail', ScheduleDetail as Mod, /task timed out after 30m/],
  ['Triggers', Triggers as Mod, 'pr-opened'],
  ['Queues', Queues as Mod, 'lancelot'],
  ['FailedTasks', FailedTasks as Mod, /rollout timed out after 600s/],
  ['Runs', Runs as Mod, 'pickup-roundtable-ui-731'],
  ['MissionWizard', MissionWizard as Mod, 'Create Mission'],
  ['ScheduleForm', ScheduleForm as Mod, 'New schedule'],
  ['Dispatch', Dispatch as Mod, /lancelot \(review\)/],
  ['Sessions', Sessions as Mod, /lancelot/],
  ['Chat', Chat as Mod, 'lancelot'],
  ['Talk', Talk as Mod, 'lancelot'],
  ['Live', Live as Mod, /lancelot/],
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
      expect(Date.now()).toBe(PAGE_NOW)
    } finally {
      spy.mockRestore()
    }
    expect(takeUnstubbedRequests()).toEqual([])
    expect(errors).toEqual([])
  })

  it('Error shows the JSON error body of the 502', async () => {
    takeUnstubbedRequests()
    const { Error: ErrorStory } = stories
    render(<ErrorStory />)
    expect((await screen.findAllByText(NO_502.has(_name) ? text : /upstream unavailable/, {}, { timeout: 3000 })).length).toBeGreaterThan(0)
    expect(takeUnstubbedRequests()).toEqual([])
  })
})

it('ScheduleForm Edit is filled from the JSON manifest, not the YAML text', async () => {
  takeUnstubbedRequests()
  const { Edit } = composeStories(ScheduleForm as Mod) as Record<string, React.ComponentType>
  render(<Edit />)
  expect(await screen.findByDisplayValue('0 7 * * *', {}, { timeout: 3000 })).toBeTruthy()
  expect(takeUnstubbedRequests()).toEqual([])
})

it('the story clock is restored when a page story unmounts', () => {
  const { Loaded } = composeStories(Runs as Mod) as Record<string, React.ComponentType>
  const { unmount } = render(<Loaded />)
  expect(Date.now()).toBe(PAGE_NOW)
  unmount()
  expect(Date.now()).not.toBe(PAGE_NOW)
})

it('the fixture fleet has a long knight name', () => {
  expect(LONG_NAME.length).toBeGreaterThan(40)
})
