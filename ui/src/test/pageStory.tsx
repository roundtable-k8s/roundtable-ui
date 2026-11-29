import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Decorator } from '@storybook/react'
import { Route, Routes } from 'react-router-dom'
import { ToastProvider } from '../components/Toast'
import { WebSocketContext, type WebSocketState } from '../hooks/useWebSocket'
import { installStubFetch, type StubRoutes } from './storyFetch'
import { PAGE_NOW, pageRoutes, type PageState } from './fixtures/pageApi'

/**
 * Page-story helper (#739): renders a whole page against the shared fixture
 * fleet (./fixtures/pageApi.ts) with a fixed clock, an idle WebSocket and
 * closed socket/stream constructors, so no page story opens a connection.
 */

const realNow = Date.now

/** Pins Date.now to PAGE_NOW while the story is mounted (from the first render on). */
function FixedNow({ now, children }: { now: number; children: ReactNode }) {
  useState(() => { Date.now = () => now })
  useEffect(() => {
    Date.now = () => now
    return () => { Date.now = realNow }
  }, [now])
  return <>{children}</>
}

/**
 * Installs the stubbed fetch once per mount. (stubFetch re-installs on every render of its
 * decorator, which clears the polled-fetch cache and aborts the page's first load when the
 * decorator renders twice, so a polled page would never leave "Loading".)
 */
function StubbedFetch({ routes, children }: { routes: StubRoutes; children: ReactNode }) {
  useState(() => installStubFetch(routes))
  return <>{children}</>
}

/** A WebSocket/EventSource that never connects: created closed, sends nothing, delivers nothing. */
class ClosedSocket extends EventTarget {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  readonly CONNECTING = 0
  readonly OPEN = 1
  readonly CLOSING = 2
  readonly CLOSED = 3
  readyState = 3
  url: string
  onopen = null
  onclose = null
  onerror = null
  onmessage = null
  constructor(url: string | URL) {
    super()
    this.url = String(url)
  }
  send() {}
  close() {}
}

/** The app's shared WebSocket connection, idle: not connected, no events, no topic messages. */
function IdleSocket({ children }: { children: ReactNode }) {
  useState(() => {
    window.WebSocket = ClosedSocket as unknown as typeof WebSocket
    window.EventSource = ClosedSocket as unknown as typeof EventSource
  })
  const value = useMemo(() => {
    const noop = () => {}
    return {
      events: [], connected: false, error: null, historyError: null, clearEvents: noop,
      subscribeTopic: () => noop, send: () => false,
    } as unknown as WebSocketState
  }, [])
  return <WebSocketContext.Provider value={value}>{children}</WebSocketContext.Provider>
}

export interface PageStoryOptions {
  /** Which fixture state the API answers with. */
  state: PageState
  /** URL the story's router starts at, e.g. `/missions/harden-ingress`. Default `/`. */
  url?: string
  /** Route pattern for pages that read route params, e.g. `/missions/:name`. */
  path?: string
  /** Extra or replacement routes for this story. */
  routes?: StubRoutes
  /** Fixed clock; default PAGE_NOW. */
  now?: number
}

/** Story `decorators` + `parameters` for a page in one state. Spread into the story object. */
export function pageStory({ state, url = '/', path, routes, now = PAGE_NOW }: PageStoryOptions) {
  const stubRoutes = pageRoutes(state, routes)
  const decorators: Decorator[] = [
    (Story) => (path ? <Routes><Route path={path} element={<Story />} /></Routes> : <Story />),
    (Story) => <StubbedFetch routes={stubRoutes}><Story /></StubbedFetch>,
    (Story) => <ToastProvider><Story /></ToastProvider>,
    (Story) => <IdleSocket><Story /></IdleSocket>,
    (Story) => <FixedNow now={now}><Story /></FixedNow>,
  ]
  return {
    decorators,
    parameters: { layout: 'fullscreen', router: { initialEntries: [url] } },
  }
}
