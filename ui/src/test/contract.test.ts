/**
 * Contract test (#789): the page fixtures (pageApi.ts) of the endpoints the
 * dashboard's Go code builds must have the shape of the real responses.
 *
 * The golden files in fixtures/api/contract are written by the Go test
 * api/fixture_contract_test.go from the real handlers (`go test -run
 * TestFixtureContract -update`). For every fixture value:
 * - every key must exist in the golden file with the same JSON type
 *   (null on either side matches any type: one golden example cannot show
 *   both a value and its absence);
 * - every key the golden file always has must be present in the fixture.
 */
import { describe, expect, it } from 'vitest'
import type { StubReply, StubRoutes } from './storyFetch'
import { loadedRoutes, pageChains } from './fixtures/pageApi'

/** The golden files, by name (`chains`, `chain-detail-<name>`, ...). */
const goldens: Record<string, unknown> = Object.fromEntries(
  Object.entries(import.meta.glob('./fixtures/api/contract/*.json', { eager: true, import: 'default' }))
    .map(([file, json]) => [file.replace(/^.*\//, '').replace(/\.json$/, ''), json]),
)
const golden = (name: string) => {
  if (!(name in goldens)) throw new Error(`no golden file ${name}.json`)
  return goldens[name]
}
/** Every chain detail golden: the fixture chains are checked against their merged shape. */
const chainDetails = Object.entries(goldens).filter(([name]) => name.startsWith('chain-detail-')).map(([, json]) => json)

type JsonType = 'null' | 'array' | 'object' | 'string' | 'number' | 'boolean'

export function jsonType(v: unknown): JsonType {
  if (v === null) return 'null'
  if (Array.isArray(v)) return 'array'
  return typeof v as JsonType
}

/** The merged shape of every example of one golden value. */
interface Shape {
  types: Set<JsonType>
  /** Object keys: their shapes and how many object examples had them. */
  keys: Map<string, Shape>
  keyCounts: Map<string, number>
  objects: number
  /** Array elements, merged. */
  items?: Shape
}

const newShape = (): Shape => ({ types: new Set(), keys: new Map(), keyCounts: new Map(), objects: 0 })

export function shapeOf(values: unknown[], shape: Shape = newShape()): Shape {
  for (const v of values) {
    const t = jsonType(v)
    shape.types.add(t)
    if (t === 'object') {
      shape.objects++
      for (const [k, child] of Object.entries(v as Record<string, unknown>)) {
        if (!shape.keys.has(k)) shape.keys.set(k, newShape())
        shapeOf([child], shape.keys.get(k)!)
        shape.keyCounts.set(k, (shape.keyCounts.get(k) ?? 0) + 1)
      }
    } else if (t === 'array') {
      shape.items ??= newShape()
      shapeOf(v as unknown[], shape.items)
    }
  }
  return shape
}

/** Keys whose value is a map with arbitrary keys (Kubernetes labels): only their type is checked. */
const FREE_FORM_MAPS = new Set(['labels'])

/** Mismatches of `value` against the golden `shape`, each naming the key and both types. */
export function contractErrors(value: unknown, shape: Shape, path: string): string[] {
  const t = jsonType(value)
  const golden = [...shape.types].filter(g => g !== 'null')
  if (t === 'null' || golden.length === 0) return []
  if (!golden.includes(t)) return [`${path}: fixture ${t}, golden ${golden.join('|')}`]
  const errors: string[] = []
  if (t === 'array' && shape.items) {
    (value as unknown[]).forEach((item, i) => errors.push(...contractErrors(item, shape.items!, `${path}[${i}]`)))
  }
  if (t === 'object' && shape.objects > 0 && !FREE_FORM_MAPS.has(path.replace(/^.*[.\]]/, ''))) {
    const obj = value as Record<string, unknown>
    for (const [k, v] of Object.entries(obj)) {
      if (v === undefined) continue
      const child = shape.keys.get(k)
      if (!child) errors.push(`${path}.${k}: fixture ${jsonType(v)}, golden missing`)
      else errors.push(...contractErrors(v, child, `${path}.${k}`))
    }
    for (const [k, n] of shape.keyCounts) {
      if (n === shape.objects && obj[k] === undefined) {
        errors.push(`${path}.${k}: fixture missing, golden ${[...shape.keys.get(k)!.types].join('|')}`)
      }
    }
  }
  return errors
}

/** The JSON a loaded page route answers to a plain GET. */
function routeJson(routes: StubRoutes, path: string): unknown {
  let route: unknown = routes[path]
  if (route === undefined) throw new Error(`no fixture route ${path}`)
  if (Array.isArray(route)) route = route.find(s => !s.query)?.reply
  else if (typeof route === 'object' && route !== null && 'reply' in route) route = (route as { reply: unknown }).reply
  const reply = (typeof route === 'function' ? (route as () => StubReply)() : route) as StubReply
  if (typeof reply !== 'object' || !('json' in reply)) throw new Error(`fixture route ${path} answers no JSON`)
  return reply.json
}

const routes = loadedRoutes()

/** Fixture route, golden file: every Go-built endpoint the page stories stub. */
const cases: [string, unknown, unknown[]][] = [
  ['/api/chains', routeJson(routes, '/api/chains'), [golden('chains')]],
  ...pageChains().map((c): [string, unknown, unknown[]] =>
    [`/api/chains/${c.name}`, routeJson(routes, `/api/chains/${c.name}`), chainDetails]),
  ['/api/fleet', routeJson(routes, '/api/fleet'), [golden('fleet')]],
  ['/api/roundtables', routeJson(routes, '/api/roundtables'), [golden('roundtables')]],
  ['/api/triggers', routeJson(routes, '/api/triggers'), [golden('triggers')]],
  ['/api/running', routeJson(routes, '/api/running'), [golden('running')]],
  ['/api/queues', routeJson(routes, '/api/queues'), [golden('queues')]],
  ['/api/health', routeJson(routes, '/api/health'), [golden('health')]],
  ['/api/cards', routeJson(routes, '/api/cards'), [golden('cards')]],
  ['/api/missions', routeJson(routes, '/api/missions'), [golden('missions')]],
]

describe('page fixtures follow the Go API responses', () => {
  it('has a chain detail golden file', () => expect(chainDetails.length).toBeGreaterThan(0))

  it.each(cases)('%s', (path, fixture, examples) => {
    expect(contractErrors(fixture, shapeOf(examples), `pageApi ${path}`)).toEqual([])
  })
})

describe('contract check', () => {
  const shape = shapeOf([[{ a: 'x', b: 1, c: null }, { a: 'y', b: 2 }]])

  it('names the fixture, the key and both types on a type mismatch', () => {
    expect(contractErrors([{ a: 1, b: 2 }], shape, 'f')).toEqual(['f[0].a: fixture number, golden string'])
  })

  it('flags keys the golden file lacks and keys it always has', () => {
    expect(contractErrors([{ a: 'x', z: true }], shape, 'f')).toEqual(['f[0].z: fixture boolean, golden missing', 'f[0].b: fixture missing, golden number'])
  })

  it('accepts null on either side and optional golden keys', () => {
    expect(contractErrors([{ a: null, b: 3, c: 'set' }, { a: 'x', b: 1 }], shape, 'f')).toEqual([])
  })
})
