import { useState, type ReactNode } from 'react'
import type { Decorator } from '@storybook/react'
import { resetPolledStore } from '../lib/polledStore'

/** What a stubbed endpoint answers: a JSON body, a text body, an error status or a request that never finishes. */
export type StubReply =
  | { json: unknown; headers?: Record<string, string> }
  | { text: string; headers?: Record<string, string> }
  | { status: number; body?: string }
  | 'pending'

type ReplyOrFn = StubReply | ((url: string) => StubReply)

/**
 * A stub that also names the request it answers: `method` (default: any) and
 * `query` parameters the request must carry (a string must equal the value,
 * `true` only requires the parameter). A request to the path that does not match
 * is unstubbed, so the story fails.
 */
export interface StubRoute {
  method?: string
  query?: Record<string, string | true>
  reply: ReplyOrFn
}

/**
 * Routes are matched on the request path. A plain reply (or a function, which gets the full
 * URL) answers any method and query; a `StubRoute`, or a list of them tried in order,
 * also matches method and query.
 */
export type StubRoutes = Record<string, ReplyOrFn | StubRoute | StubRoute[]>

/** One request a story's fetch received: upper-case method, path and query parameters. */
export interface StubRequest {
  method: string
  path: string
  query: Record<string, string>
}

function respond(reply: StubReply, signal?: AbortSignal | null): Promise<Response> {
  if (reply === 'pending') {
    return new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
  }
  if ('json' in reply) return Promise.resolve(new Response(JSON.stringify(reply.json), { status: 200, headers: { 'Content-Type': 'application/json', ...reply.headers } }))
  if ('text' in reply) return Promise.resolve(new Response(reply.text, { status: 200, headers: { 'Content-Type': 'text/plain', ...reply.headers } }))
  return Promise.resolve(new Response(reply.body ?? '', { status: reply.status }))
}

/** Stubbed requests that will answer (not 'pending') and have not yet. */
const inFlight = new Set<Promise<unknown>>()

/**
 * Resolves once every stubbed request has answered and the macrotasks queued by its handlers
 * (reading the body, setting state) have run; requests those handlers start are awaited too.
 * The story smoke test calls it (inside act) to check the loaded state. Gives up after `rounds`.
 */
export async function settleStubbedRequests(rounds = 20): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await Promise.allSettled([...inFlight])
    await new Promise((r) => setTimeout(r, 0))
    if (inFlight.size === 0) {
      await new Promise((r) => setTimeout(r, 0))
      if (inFlight.size === 0) return
    }
  }
}

/** Requests no stub answered since the last `takeUnstubbedRequests()`; the story smoke test fails on any. */
const unstubbed: string[] = []

/** Returns and clears the requests no stub answered. */
export function takeUnstubbedRequests(): string[] {
  return unstubbed.splice(0)
}

/** Every request a story's fetch received (stubbed or not) since the last `takeRequests()`. */
const requests: StubRequest[] = []

/** Returns and clears the recorded requests, so a test or `play` can assert method, path and query. */
export function takeRequests(): StubRequest[] {
  return requests.splice(0)
}

function readRequest(input: RequestInfo | URL, init?: RequestInit): StubRequest & { url: string } {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const url = /^[a-z][a-z+.-]*:\/\//i.test(raw) ? ((u) => u.pathname + u.search)(new URL(raw)) : raw
  const method = (init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase()
  const bare = url.split('#', 1)[0]
  const q = bare.indexOf('?')
  const path = q < 0 ? bare : bare.slice(0, q)
  return { url, method, path, query: Object.fromEntries(new URLSearchParams(q < 0 ? '' : bare.slice(q + 1))) }
}

function record(req: StubRequest) {
  requests.push({ method: req.method, path: req.path, query: req.query })
}

/** How an unstubbed request is named: the path for a GET, else `METHOD path`; `detail` adds the query and why no stub matched. */
function describeRequest(req: StubRequest, detail?: string): string {
  const name = req.method === 'GET' ? req.path : `${req.method} ${req.path}`
  if (detail === undefined) return name
  const qs = new URLSearchParams(req.query).toString()
  return `${name}${qs ? `?${qs}` : ''} (${detail})`
}

/** A request no stub answers: recorded (the jsdom story test fails on it) and rejected, never sent to the network. */
function reject(req: StubRequest, detail?: string): Promise<Response> {
  const name = describeRequest(req, detail)
  unstubbed.push(name)
  return Promise.reject(new TypeError(`story made an unstubbed request to ${name}; add it to stubFetch (.storybook/preview.tsx installs a loud default)`))
}

function unstubbedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = readRequest(input, init)
  record(req)
  return reject(req)
}

function isStubRoute(route: unknown): route is StubRoute {
  return typeof route === 'object' && route !== null && 'reply' in route
}

/** Whether `stub` answers `req`: same method (if named) and every required query parameter. */
export function stubMatches(stub: StubRoute, req: Pick<StubRequest, 'method' | 'query'>): boolean {
  if (stub.method !== undefined && stub.method.toUpperCase() !== req.method) return false
  return Object.entries(stub.query ?? {}).every(([k, v]) => k in req.query && (v === true || req.query[k] === v))
}

function describeStub(stub: StubRoute): string {
  const q = Object.entries(stub.query ?? {}).map(([k, v]) => (v === true ? k : `${k}=${v}`)).join('&')
  return `${stub.method?.toUpperCase() ?? 'any method'}${q ? ` ?${q}` : ''}`
}

/** The reply for `req`, or why the stubs of its path do not match it. */
export function matchRoute(routes: StubRoutes, req: StubRequest): { reply: ReplyOrFn } | { miss?: string } {
  const route = routes[req.path]
  if (route === undefined) return {}
  if (!Array.isArray(route) && !isStubRoute(route)) return { reply: route }
  const stubs = Array.isArray(route) ? route : [route]
  const hit = stubs.find((stub) => stubMatches(stub, req))
  if (hit) return { reply: hit.reply }
  return { miss: `stubbed for ${stubs.map(describeStub).join(', ')}` }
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
 * Installs the stubbed fetch once per mount. Installing on every render would clear the
 * polled-fetch cache and abort the first load whenever the decorator re-renders, so a
 * component that polls would never leave "Loading".
 */
export function StubbedFetch({ routes, children }: { routes: StubRoutes; children: ReactNode }) {
  useState(() => installStubFetch(routes))
  return <>{children}</>
}

/**
 * Story decorator for components that fetch their own data: replaces window.fetch with a stub
 * answering `routes` (no network), and clears the shared polled-fetch cache so each story
 * starts from its own responses. Unlisted URLs fail loudly (see `unstubbedFetch`).
 */
export function stubFetch(routes: StubRoutes): Decorator {
  return (Story) => <StubbedFetch routes={routes}><Story /></StubbedFetch>
}

/** What stubFetch does once per mount: clear the polled-fetch cache and answer fetch from `routes`. */
export function installStubFetch(routes: StubRoutes) {
  resetPolledStore()
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const req = readRequest(input, init)
    record(req)
    const match = matchRoute(routes, req)
    if (!('reply' in match)) return reject(req, match.miss)
    const reply = typeof match.reply === 'function' ? match.reply(req.url) : match.reply
    const res = respond(reply, init?.signal)
    if (reply !== 'pending') {
      const done = res.finally(() => inFlight.delete(done)).catch(() => {})
      inFlight.add(done)
    }
    return res
  }) as typeof fetch
}
