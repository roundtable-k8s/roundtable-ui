import { describe, it, expect } from 'vitest'
import {
  buildManifest, buildRequest, buildSpec, emptyForm, fieldMessage, formFieldFor, formFromManifest, manifestYaml, targetKind,
  CALLER_ANNOTATION, GATEWAY_LABEL, GATEWAY_LABEL_VALUE, type ScheduleForm, type TriggerManifest,
} from './scheduleForm'
// Recorded with the gateway's own manifest code (roundtable 7c2bfd4,
// internal/gateway scheduleManifest) for Triggers created through the
// gateway by the caller "dashboard", with the API server's CRD defaults
// applied. The .json files are the same manifests as
// GET /api/schedules/{namespace}/{name}/manifest?format=json returns them.
import knightYaml from './__fixtures__/schedule-manifests/knight.yaml?raw'
import chainYaml from './__fixtures__/schedule-manifests/chain.yaml?raw'
import missionYaml from './__fixtures__/schedule-manifests/mission.yaml?raw'
import knightJson from './__fixtures__/schedule-manifests/knight.json?raw'
import chainJson from './__fixtures__/schedule-manifests/chain.json?raw'
import missionJson from './__fixtures__/schedule-manifests/mission.json?raw'

/** What the gateway adds to a schedule the dashboard creates. */
const savedByDashboard = { labels: { [GATEWAY_LABEL]: GATEWAY_LABEL_VALUE }, annotations: { [CALLER_ANNOTATION]: 'dashboard' } }

const knightForm: ScheduleForm = {
  ...emptyForm('roundtable'), name: 'morning-brief', table: 'fleet-a', kind: 'knight', knight: 'galahad',
  task: 'Summarise the overnight alerts.\nList anything still firing: "critical" first.',
  cron: '0 7 * * 1-5', timeZone: 'Europe/Berlin', concurrency: 'Forbid',
}
const chainForm: ScheduleForm = {
  ...emptyForm('roundtable'), name: 'nightly-digest', kind: 'chain', chain: 'daily-digest',
  input: 'Digest for {{ .Event.Time.Format "2006-01-02" }}', cron: '30 2 * * *', timeZone: 'UTC', concurrency: 'Allow', suspend: true,
}
const missionForm: ScheduleForm = {
  ...emptyForm('roundtable'), name: 'weekly-review', table: 'fleet-a', kind: 'mission',
  objective: "Review last week's incidents: #1 priority is anything that paged twice, then summarise the follow-ups that are still open and who owns them",
  costBudgetUSD: '5.00', cron: '0 9 * * 1', timeZone: 'America/New_York', concurrency: 'Allow',
}

describe('YAML preview', () => {
  it.each([
    ['knight', knightForm, knightYaml],
    ['chain', chainForm, chainYaml],
    ['mission', missionForm, missionYaml],
  ])('equals the recorded manifest for a %s target', (_, form, want) => {
    expect(manifestYaml(form, undefined, savedByDashboard)).toBe(want)
  })

  it('has no gateway label or caller annotation for a new schedule (YAML to commit to Git)', () => {
    const y = manifestYaml(knightForm)
    expect(y).not.toContain('labels:')
    expect(y).not.toContain('annotations:')
    expect(y.startsWith('apiVersion: ai.roundtable.io/v1alpha1\nkind: Trigger\nmetadata:\n  name: morning-brief\n  namespace: roundtable\nspec:\n')).toBe(true)
  })

  it.each([
    ['knight', knightJson, knightYaml],
    ['chain', chainJson, chainYaml],
    ['mission', missionJson, missionYaml],
  ])('round-trips an unchanged %s schedule to its manifest when editing', (_, json, want) => {
    const base = JSON.parse(json) as TriggerManifest
    expect(manifestYaml(formFromManifest(base), base)).toBe(want)
  })

  it('round-trips a schedule without a timeZone and leaves an empty one out', () => {
    const base = JSON.parse(chainJson) as TriggerManifest
    delete (base.spec.source as { schedule: { timeZone?: string } }).schedule.timeZone
    const form = formFromManifest(base)
    expect(form.timeZone).toBe('')
    const yaml = manifestYaml(form, base)
    expect(yaml).toBe(chainYaml.replace('      timeZone: UTC\n', ''))
    expect(yaml).not.toContain('timeZone')
    expect(buildSpec({ ...form, timeZone: '  ' }, base.spec).source).toEqual({ schedule: { cron: '30 2 * * *' } })
  })
})

describe('buildSpec', () => {
  it('keeps fields the form does not show when editing', () => {
    const base = {
      source: { schedule: { cron: '0 7 * * *', timeZone: 'UTC', startingDeadlineSeconds: 300 } },
      target: { knight: { name: 'galahad', task: 'old', model: 'opus', timeoutSeconds: 600 } },
      dedupeKey: '{{ .Event.Time }}', concurrency: { policy: 'Allow', maxActive: 2 }, ttlSecondsAfterFinished: 0,
    }
    const spec = buildSpec({ ...emptyForm('roundtable'), kind: 'knight', knight: 'percival', task: 'new', cron: '0 8 * * *', concurrency: 'Forbid' }, base)
    expect(spec).toEqual({
      source: { schedule: { cron: '0 8 * * *', timeZone: 'UTC', startingDeadlineSeconds: 300 } },
      target: { knight: { name: 'percival', task: 'new', model: 'opus', timeoutSeconds: 600 } },
      dedupeKey: '{{ .Event.Time }}', concurrency: { policy: 'Forbid', maxActive: 2 }, ttlSecondsAfterFinished: 0,
    })
  })

  it('drops the old target and input when the target kind changes', () => {
    const base = { source: { schedule: { cron: '* * * * *' } }, target: { chainRef: { name: 'c' } }, input: 'x' }
    const spec = buildSpec({ ...missionForm }, base)
    expect(spec.target).toEqual({ mission: { objective: missionForm.objective, costBudgetUSD: '5.00', metaMission: true } })
    expect(spec.input).toBeUndefined()
  })

  it('builds the request body', () => {
    expect(buildRequest({ ...chainForm, name: ' nightly-digest ', input: '', suspend: false, table: 'fleet-b' })).toEqual({
      name: 'nightly-digest', namespace: 'roundtable',
      spec: {
        source: { schedule: { cron: '30 2 * * *', timeZone: 'UTC' } }, target: { chainRef: { name: 'daily-digest' } },
        concurrency: { policy: 'Allow' }, roundTableRef: { name: 'fleet-b' }, ttlSecondsAfterFinished: 86400,
      },
    })
  })
})

describe('gateway field errors', () => {
  it.each([
    ['name', 'name'],
    ['spec.source.schedule.cron', 'cron'],
    ['spec.source.schedule.timeZone', 'timeZone'],
    ['spec.source.schedule.startingDeadlineSeconds', 'cron'],
    ['spec.target.knight.name', 'knight'],
    ['spec.target.knight.task', 'task'],
    ['spec.target.chainRef.name', 'chain'],
    ['spec.target.mission.objective', 'objective'],
    ['spec.target.mission.costBudgetUSD', 'costBudgetUSD'],
    ['spec.target', 'kind'],
    ['spec.input', 'input'],
    ['spec.roundTableRef.name', 'table'],
    ['spec.concurrency.policy', 'concurrency'],
    ['namespace', 'namespace'],
    ['spec.suspend', 'suspend'],
    ['spec.target.knights', 'kind'],
    ['spec.target.knight[0]', 'knight'],
    ['spec.dedupeKey', ''],
    [undefined, ''],
  ])('maps %s to the %s field', (field, want) => {
    expect(formFieldFor(field)).toBe(want)
  })

  it('strips the field prefix from the message', () => {
    expect(fieldMessage('invalid request: spec.source.schedule.cron: "every day" is not a valid cron expression', 'spec.source.schedule.cron'))
      .toBe('"every day" is not a valid cron expression')
  })

  it('strips the gateway prefix only at the start, and with or without a space after it', () => {
    expect(fieldMessage('invalid request:  bad')).toBe('bad')
    expect(fieldMessage('invalid request:bad')).toBe('bad')
    expect(fieldMessage('see invalid request: bad')).toBe('see invalid request: bad')
  })

  it('strips the field only when the message starts with "field: "', () => {
    expect(fieldMessage('name: must not be empty', 'name')).toBe('must not be empty')
    expect(fieldMessage('named: x', 'name')).toBe('named: x')
    expect(fieldMessage('other: y', 'name')).toBe('other: y')
    expect(fieldMessage('some message')).toBe('some message')
    expect(fieldMessage(': x', '')).toBe(': x')
  })
})

describe('form defaults and parsing', () => {
  it('starts a new form with the defaults', () => {
    expect(emptyForm('ns')).toEqual({
      name: '', namespace: 'ns', table: '', kind: 'knight', knight: '', task: '', chain: '', input: '',
      objective: '', costBudgetUSD: '1.00', cron: '0 7 * * 1-5', timeZone: 'UTC', concurrency: 'Forbid', suspend: false,
    })
  })

  it('reads the target kind, and a null target as a chain', () => {
    expect(targetKind({ target: { knight: { name: 'k' } } })).toBe('knight')
    expect(targetKind({ target: { mission: { objective: 'o' } } })).toBe('mission')
    expect(targetKind({ target: { chainRef: { name: 'c' } } })).toBe('chain')
    expect(targetKind({ target: null })).toBe('chain')
    expect(targetKind({})).toBe('chain')
  })

  it('defaults a mission budget to 1.00 and maps the concurrency policy', () => {
    const manifest = (policy: unknown): TriggerManifest => ({
      metadata: { name: 'm', namespace: 'ns' },
      spec: { source: { schedule: { cron: '* * * * *' } }, target: { mission: { objective: 'o' } }, concurrency: { policy } },
    })
    expect(formFromManifest(manifest('Forbid')).concurrency).toBe('Forbid')
    expect(formFromManifest(manifest('Replace')).concurrency).toBe('Replace')
    expect(formFromManifest(manifest('Allow')).concurrency).toBe('Allow')
    expect(formFromManifest(manifest(undefined)).concurrency).toBe('Allow')
    expect(formFromManifest(manifest('Other')).concurrency).toBe('Allow')
    expect(formFromManifest(manifest(undefined)).costBudgetUSD).toBe('1.00')
  })

  it('drops a mission\'s own fields when the old target was a knight', () => {
    const base = {
      source: { schedule: { cron: '* * * * *' } },
      target: { knight: { name: 'k', task: 't' }, mission: { objective: 'o', costBudgetUSD: '9.00', metaMission: false, planner: 'p' } },
    } as Record<string, unknown>
    const spec = buildSpec({ ...missionForm, costBudgetUSD: '5.00' }, base)
    expect(spec.target).toEqual({ mission: { objective: missionForm.objective, costBudgetUSD: '5.00', metaMission: true } })
  })
})

describe('form values are trimmed', () => {
  it('trims the cron, budget and namespace, and leaves a blank namespace out of the request', () => {
    expect(buildSpec({ ...chainForm, cron: ' 0 7 * * * ' }).source).toEqual({ schedule: { cron: '0 7 * * *', timeZone: 'UTC' } })
    expect(buildSpec({ ...missionForm, costBudgetUSD: ' 5.00 ' }).target).toEqual({
      mission: { objective: missionForm.objective, costBudgetUSD: '5.00', metaMission: true },
    })
    expect(buildRequest({ ...chainForm, namespace: ' roundtable ' }).namespace).toBe('roundtable')
    const none = buildRequest({ ...chainForm, namespace: '' })
    expect(none).not.toHaveProperty('namespace')
    expect(buildRequest({ ...chainForm, namespace: '  ' })).not.toHaveProperty('namespace')
  })

  it('trims the name, and leaves a blank namespace out of the manifest metadata', () => {
    expect(buildManifest({ ...chainForm, name: ' nightly-digest ' }).metadata).toEqual({ name: 'nightly-digest', namespace: 'roundtable' })
    const m = buildManifest({ ...chainForm, namespace: '  ' }).metadata as Record<string, unknown>
    expect(m.namespace).toBeUndefined()
    expect(buildManifest({ ...chainForm, namespace: ' ns ' }).metadata).toMatchObject({ namespace: 'ns' })
  })

  it('leaves the last-applied annotation out of the manifest', () => {
    const base = {
      metadata: {
        name: 'nightly-digest', namespace: 'roundtable',
        annotations: { 'kubectl.kubernetes.io/last-applied-configuration': '{}', keep: 'me' },
      },
      spec: JSON.parse(chainJson).spec,
    } as TriggerManifest
    const m = buildManifest(chainForm, base).metadata as { annotations?: Record<string, string> }
    expect(m.annotations).toEqual({ keep: 'me' })
  })
})
