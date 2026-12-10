import type { Decorator } from '@storybook/react'
import { resetPolledStore } from '../lib/polledStore'

/** What a stubbed endpoint answers: a JSON body, a text body, an error status or a request that never finishes. */
export type StubReply =
  | { json: unknown; headers?: Record<string, string> }
  | { text: string; headers?: Record<string, string> }
  | { status: number; body?: string }
  | 'pending'

/** Routes are matched on the request path (query string ignored); a function gets the full URL. */
export type StubRoutes = Record<string, StubReply | ((url: string) => StubReply)>

function respond(reply: StubReply, signal?: AbortSignal | null): Promise<Response> {
  if (reply === 'pending') {
    return new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
  }
  if ('json' in reply) return Promise.resolve(new Response(JSON.stringify(reply.json), { status: 200, headers: { 'Content-Type': 'application/json', ...reply.headers } }))
  if ('text' in reply) return Promise.resolve(new Response(reply.text, { status: 200, headers: { 'Content-Type': 'text/plain', ...reply.headers } }))
  return Promise.resolve(new Response(reply.body ?? '', { status: reply.status }))
}

/** Paths requested without a stub since the last `takeUnstubbedRequests()`; the story smoke test fails on any. */
const unstubbed: string[] = []

/** Returns and clears the requests no stub answered. */
export function takeUnstubbedRequests(): string[] {
  return unstubbed.splice(0)
}

/** A request no stub answers: recorded (the jsdom story test fails on it) and rejected, never sent to the network. */
function unstubbedFetch(input: RequestInfo | URL): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
  const path = url.split(/[?#]/, 1)[0]
  unstubbed.push(path)
  return Promise.reject(new TypeError(`story made an unstubbed request to ${path}; add it to stubFetch (.storybook/preview.tsx installs a loud default)`))
}

/** Global story decorator: every story starts with a fetch that fails loudly instead of reaching the network. */
export const noNetwork: Decorator = (Story, context) => {
  // Once per story: a re-render of this outer decorator must not undo the story's own stubFetch.
  if (installedFor !== context.id) {
    installedFor = context.id
    window.fetch = unstubbedFetch as typeof fetch
  }
  return <Story />
}
let installedFor: string | undefined

/**
 * Story decorator for components that fetch their own data: replaces window.fetch with a stub
 * answering `routes` (no network), and clears the shared polled-fetch cache so each story
 * starts from its own responses. Unlisted URLs fail loudly (see `unstubbedFetch`).
 */
export function stubFetch(routes: StubRoutes): Decorator {
  return (Story) => {
    installStubFetch(routes)
    return <Story />
  }
}

/** What stubFetch does on each render: clear the polled-fetch cache and answer fetch from `routes`. */
export function installStubFetch(routes: StubRoutes) {
  resetPolledStore()
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
    const path = url.split(/[?#]/, 1)[0]
    const route = routes[path]
    if (route === undefined) return unstubbedFetch(input)
    return respond(typeof route === 'function' ? route(url) : route, init?.signal)
  }) as typeof fetch
}
