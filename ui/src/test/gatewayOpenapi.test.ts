/**
 * Relayed endpoints (#799): schedules, schedule runs, gateway runs, dead
 * letters, usage and chat knights pass through the Go API unchanged, so their
 * fixtures are validated against the gateway's own OpenAPI schema
 * (contract/openapi.json, see contract/README.md).
 */
import Ajv2020 from 'ajv/dist/2020'
import addFormats from 'ajv-formats'
import { describe, expect, it } from 'vitest'
import openapi from './contract/openapi.json'
import { loadedRoutes, pageDeadLetters, pageGatewayRuns, pageScheduleRuns, pageSchedules } from './fixtures/pageApi'
import { usageByKind, usageByKnight, usageByModel, usageByStatus, usageEmpty } from './fixtures/usage'

type Json = Record<string, any>
const doc = JSON.parse(JSON.stringify(openapi)) as Json

/**
 * Schemas too loose to catch a wrong value: the gateway documents the allowed
 * strings in a description but declares plain `string` (tracked in
 * roundtable-k8s/roundtable). Tightened here so a bad value still fails.
 */
const TIGHTENED: Record<string, Record<string, string[]>> = {
  ScheduleRun: { outcome: ['succeeded', 'failed', 'partiallySucceeded', 'lost', 'skipped', 'pending', 'running', 'unknown'] },
}
for (const [schema, props] of Object.entries(TIGHTENED)) {
  for (const [prop, values] of Object.entries(props)) doc.components.schemas[schema].properties[prop].enum = values
}
doc.components.schemas.ScheduleView.properties.lastResult.properties.outcome.enum = ['started', 'skipped', 'succeeded', 'failed', 'lost']

const ajv = new Ajv2020({ strict: false, allErrors: true })
addFormats(ajv)
ajv.addSchema(doc, 'gateway')

const esc = (s: string) => s.replace(/~/g, '~0').replace(/\//g, '~1')
/** Errors of `value` against the 200 response of `GET path`. */
export function responseErrors(path: string, value: unknown): string[] {
  const validate = ajv.compile({ $ref: `gateway#/paths/${esc(path)}/get/responses/200/content/application~1json/schema` })
  validate(value)
  return (validate.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message}${e.params ? ' ' + JSON.stringify(e.params) : ''}`)
}

const json = (path: string) => (loadedRoutes()[path] as () => { json: unknown })().json

describe('relayed fixtures follow the gateway OpenAPI schema', () => {
  // `caller` is not in the gateway's Run schema (see the PR); it is left out of the check.
  const cases: [string, string, unknown][] = [
    ['/v1/schedules', '/api/schedules', { schedules: pageSchedules() }],
    ['/v1/schedules/{namespace}/{name}/runs', '/api/schedules/…/runs', { runs: pageScheduleRuns() }],
    ['/v1/runs', '/api/gateway/runs', { runs: pageGatewayRuns().map(({ caller: _caller, ...r }) => r) }],
    ['/v1/dead-letters', '/api/dead-letters', { deadLetters: pageDeadLetters(), total: 1 }],
    ['/v1/knights', '/api/chat/knights', json('/api/chat/knights')],
  ]
  it.each(cases)('%s (%s)', (path, _api, fixture) => {
    expect(responseErrors(path, fixture)).toEqual([])
  })

  const usage = { usageByKnight, usageByModel, usageByKind, usageByStatus, usageEmpty }
  it.each(Object.entries(usage))('/v1/usage (%s)', (_name, fixture) => {
    // The gateway omits oldestRecordAt when it holds no record; the UI type models that as null.
    const { oldestRecordAt, ...rest } = fixture
    const body = { since: '2026-02-23T00:00:00Z', until: '2026-03-02T00:00:00Z', bucket: 'day', tz: 'UTC', ...rest, ...(oldestRecordAt ? { oldestRecordAt } : {}) }
    expect(responseErrors('/v1/usage', body)).toEqual([])
  })
})

describe('the schema check catches wrong fixtures', () => {
  const [first] = pageSchedules()
  it('rejects an outcome outside the schema', () => {
    const runs = pageScheduleRuns().map((r, i) => (i === 0 ? { ...r, outcome: 'exploded' } : r))
    expect(responseErrors('/v1/schedules/{namespace}/{name}/runs', { runs })).not.toEqual([])
    const bad = { ...first, lastResult: { time: '2026-03-01T00:00:00Z', outcome: 'exploded' } }
    expect(responseErrors('/v1/schedules', { schedules: [bad] })).not.toEqual([])
  })
  it('rejects a missing required field', () => {
    const { cron: _cron, ...noCron } = first
    expect(responseErrors('/v1/schedules', { schedules: [noCron] })).not.toEqual([])
    expect(responseErrors('/v1/schedules', { schedules: [first] })).toEqual([])
  })
})
