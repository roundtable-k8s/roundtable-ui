import type { Decorator } from '@storybook/react'
import { resetPolledStore } from '../lib/polledStore'

/** What a stubbed endpoint answers: a JSON body, a text body, an error status or a request that never finishes. */
export type StubReply =
  | { json: unknown }
  | { text: string }
  | { status: number; body?: string }
  | 'pending'

/** Routes are matched on the request path (query string ignored); a function gets the full URL. */
export type StubRoutes = Record<string, StubReply | ((url: string) => StubReply)>

function respond(reply: StubReply, signal?: AbortSignal | null): Promise<Response> {
  if (reply === 'pending') {
    return new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
  }
  if ('json' in reply) return Promise.resolve(new Response(JSON.stringify(reply.json), { status: 200, headers: { 'Content-Type': 'application/json' } }))
  if ('text' in reply) return Promise.resolve(new Response(reply.text, { status: 200, headers: { 'Content-Type': 'text/plain' } }))
  return Promise.resolve(new Response(reply.body ?? '', { status: reply.status }))
}

/**
 * Story decorator for components that fetch their own data: replaces window.fetch with a stub
 * answering `routes` (no network), and clears the shared polled-fetch cache so each story
 * starts from its own responses. Unlisted URLs answer 404.
 */
export function stubFetch(routes: StubRoutes): Decorator {
  return (Story) => {
    resetPolledStore()
    window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
      const path = url.split(/[?#]/, 1)[0]
      const route = routes[path]
      if (route === undefined) return respond({ status: 404, body: `no stub for ${path}` })
      return respond(typeof route === 'function' ? route(url) : route, init?.signal)
    }) as typeof fetch
    return <Story />
  }
}
