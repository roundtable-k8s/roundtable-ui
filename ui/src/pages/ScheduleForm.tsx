import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, CalendarClock, GitBranch, Link2, Save, Shield, Target } from 'lucide-react'
import { apiPost, apiPut, ApiError } from '../lib/api'
import { useCards } from '../hooks/useCards'
import { usePolledFetch } from '../hooks/usePolledFetch'
import { useSchedule } from '../hooks/useSchedule'
import { useConfig } from '../hooks/useConfig'
import { useTables } from '../hooks/useTables'
import { useVisibleInterval } from '../hooks/useVisibleInterval'
import { PageHeader, ErrorBanner, Spinner, Button, LinkButton, CopyButton, Field, TextInput, TextArea, SelectInput } from '../components/ui'
import { sanitizeText } from '../lib/untrusted'
import { scheduleApi, schedulePreviewUrl, type Schedule, type ScheduleNextRuns } from '../lib/schedules'
import { CRON_PRESETS, CronError, formatInZone, nextRuns } from '../lib/cron'
import {
  buildRequest, emptyForm, fieldMessage, formFieldFor, formFromManifest, manifestYaml,
  GATEWAY_LABEL, GATEWAY_LABEL_VALUE, CALLER_ANNOTATION,
  type ConcurrencyPolicy, type FormField, type ScheduleForm, type TargetKind, type TriggerManifest,
} from '../lib/scheduleForm'
import type { Chain } from '../lib/types'

const CHAINS_URL = '/api/chains?copies=exclude&limit=500'

function timeZones(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
  try {
    // Stryker disable next-line OptionalChaining: without ?. the call throws and the catch returns the same ['UTC']
    const zones = intl.supportedValuesOf?.('timeZone') ?? []
    return zones.includes('UTC') ? zones : ['UTC', ...zones]
  } catch {
    return ['UTC']
  }
}

const PREVIEW_DEBOUNCE_MS = 400

/** The cron's next runs: the gateway's answer (local and UTC), or the local parser when the gateway is unreachable. */
export function NextRunsPreview({ cron, timeZone, now }: { cron: string; timeZone: string; now: Date }) {
  const zone = timeZone || 'UTC'
  const empty = cron.trim() === ''
  // Debounced: the gateway is asked once the input settles. The request is keyed by its url,
  // so an answer for the previous cron or zone is never shown under the new heading.
  const url = empty ? null : schedulePreviewUrl(cron, zone, 5)
  const [settled, setSettled] = useState<string | null>(null)
  useEffect(() => {
    // Stryker disable next-line ConditionalExpression: with no url, setSettled(null) changes nothing (asked stays null)
    if (!url) return
    const timer = setTimeout(() => setSettled(url), PREVIEW_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [url])
  // Stryker disable next-line ConditionalExpression: url null gives asked null either way (settled is null or differs)
  const asked = url !== null && settled === url ? url : null
  const { data, error, errorStatus } = usePolledFetch<ScheduleNextRuns | null>(asked, 0, null)
  // A 4xx is the gateway rejecting the cron: show its message. Anything else (5xx,
  // network) falls back to the local parser.
  // Stryker disable next-line ConditionalExpression,LogicalOperator: an unset errorStatus is never >= 400; errorStatus is only set together with the error, and the store clears both
  const rejected = error !== null && errorStatus !== undefined && errorStatus >= 400 && errorStatus < 500
  const remote = asked && !error ? data : null
  const hint = asked && rejected ? error : ''
  // Stryker disable next-line EqualityOperator,ConditionalExpression,BooleanLiteral,LogicalOperator: performance only; a different fallback only changes whether the unused local runs are computed, because the gateway's answer or the hint is rendered first
  const fallback = !!asked && error !== null && !rejected

  // Stryker disable next-line ArrayDeclaration: the local list is assigned before it is read, so its initial value is never rendered
  let local: Date[] = []
  let localError = ''
  // Stryker disable next-line ConditionalExpression,LogicalOperator: performance only; the local runs are computed but the gateway's answer or hint is rendered first
  if (!empty && (fallback || (!remote && !hint))) {
    try {
      local = nextRuns(cron, zone, now, 3)
    } catch (e) {
      localError = e instanceof CronError ? e.message : 'Cannot compute the next runs'
    }
  }
  const times = remote?.times ?? []
  return (
    <div data-testid="next-runs" className="rounded-lg border border-roundtable-steel bg-roundtable-navy/60 px-3 py-2 text-xs">
      <div className="text-gray-400 mb-1">Next runs ({zone})</div>
      {empty
        ? <p className="text-gray-400">Enter a cron expression.</p>
        : hint
        ? <p role="alert" className="text-amber-300">{sanitizeText(hint)}</p>
        : remote
          ? times.length === 0
            ? <p className="text-gray-400">No run in the next five years.</p>
            : <ol className="space-y-0.5 text-gray-200">{times.map((t) => (
              <li key={t.time} title={t.time}>{sanitizeText(t.local)} <span className="text-gray-400">· {sanitizeText(t.time)} UTC</span></li>
            ))}</ol>
          : localError
            ? <p className="text-amber-300">{localError}</p>
            : local.length === 0
              ? <p className="text-gray-400">No run in the next five years.</p>
              : <ol className="space-y-0.5 text-gray-200">{local.map((r) => <li key={r.getTime()} title={r.toISOString()}>{formatInZone(r, zone)}</li>)}</ol>}
    </div>
  )
}

function KindButton({ kind, current, onSelect, icon, children }: {
  kind: TargetKind
  current: TargetKind
  onSelect: (k: TargetKind) => void
  icon: ReactNode
  children: ReactNode
}) {
  const active = kind === current
  return (
    // Stryker disable next-line StringLiteral: button tone, a style choice
    <Button role="radio" aria-checked={active} tone={active ? 'gold' : 'gray'} onClick={() => onSelect(kind)}>
      {icon} {children}
    </Button>
  )
}

type Errors = Partial<Record<FormField, string>>

/**
 * Create (/schedules/new) or edit (/schedules/:namespace/:name/edit) a
 * schedule, with a live YAML preview of the Trigger it saves (#302).
 */
export function ScheduleFormPage() {
  // Keyed by route identity: /schedules/new and each edit URL get fresh form state.
  const params = useParams<{ namespace: string; name: string }>()
  // Stryker disable next-line StringLiteral: only the separator and the empty fallback of the remount key; any distinct text keeps the routes apart
  return <ScheduleFormBody key={`${params.namespace ?? ''}/${params.name ?? ''}`} />
}

function ScheduleFormBody() {
  const params = useParams<{ namespace: string; name: string }>()
  // Stryker disable next-line LogicalOperator: the edit route always has both params
  const editing = !!(params.namespace && params.name)
  const navigate = useNavigate()
  const tables = useTables()
  const { cards } = useCards()

  const [form, setForm] = useState<ScheduleForm>(() => emptyForm(params.namespace ?? ''))
  const view = useSchedule(params.namespace, params.name, 0)
  const manifestResp = usePolledFetch<TriggerManifest | null>(
    editing ? `${scheduleApi(params.namespace as string, params.name as string, 'manifest')}?format=json` : null, 0, null)
  // The store replays a URL's last answer (up to 30 s) while it reloads: only an answer loaded
  // after the form opened counts, or a just-saved edit would be reverted by the stale manifest.
  const openedAt = useRef(Date.now()).current
  const manifest = manifestResp.updatedAt !== null && manifestResp.updatedAt >= openedAt ? manifestResp.data : null
  const base = manifest ?? undefined
  // Stryker disable next-line StringLiteral: managedBy is only compared with 'git', so any other placeholder shows the form the same way
  const managedBy: Schedule['managedBy'] | '' = view.data?.managedBy ?? ''
  const loadError = editing ? (view.error ?? manifestResp.error ?? '') : ''
  const loading = editing && !loadError && (!view.data || !manifest)
  const chainsResp = usePolledFetch<Chain[] | null>(CHAINS_URL, 0, null).data
  const chains = useMemo(() => (Array.isArray(chainsResp) ? chainsResp : []), [chainsResp])
  const [errors, setErrors] = useState<Errors>({})
  const [saving, setSaving] = useState(false)
  const [now, setNow] = useState(() => new Date())
  // Stryker disable next-line ArrayDeclaration: the dependency list of a memo over a pure function; the value is the same either way
  const zones = useMemo(timeZones, [])

  useVisibleInterval(() => setNow(new Date()), 60_000)

  // A new schedule goes to the dashboard's namespace unless one is typed.
  const configNamespace = useConfig().namespace
  useEffect(() => {
    if (editing || !configNamespace) return
    setForm((f) => (f.namespace ? f : { ...f, namespace: configNamespace }))
  }, [editing, configNamespace])

  // The form starts from the loaded manifest once; later edits are the user's.
  const filled = useRef(false)
  useEffect(() => {
    if (filled.current || !manifest) return
    filled.current = true
    setForm(formFromManifest(manifest))
  }, [manifest])

  const set = <K extends keyof ScheduleForm>(key: K, value: ScheduleForm[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
    // Stryker disable next-line ObjectLiteral,ConditionalExpression: errors holds one key at a time, so clearing that key and returning an object with the same content are the same
    setErrors((e) => (e[key] || e[''] ? { ...e, [key]: undefined, '': undefined } : e))
  }

  const setKind = (kind: TargetKind) => {
    setForm((f) => ({
      ...f, kind,
      // Replace is not supported for knight and mission targets.
      concurrency: kind !== 'chain' && f.concurrency === 'Replace' ? 'Forbid' : f.concurrency,
    }))
    setErrors((e) => ({ ...e, kind: undefined, '': undefined }))
  }

  const knights = useMemo(() => {
    const names = new Set<string>()
    for (const c of cards.values()) if (!form.table || c.table === form.table) names.add(c.knight)
    if (form.knight) names.add(form.knight)
    return [...names].sort()
  }, [cards, form.table, form.knight])

  const chainNames = useMemo(() => {
    const names = new Set(chains.filter((c) => !form.table || !c.roundTableRef || c.roundTableRef === form.table).map((c) => c.name))
    if (form.chain) names.add(form.chain)
    return [...names].sort()
  }, [chains, form.table, form.chain])

  const yaml = useMemo(() => {
    try {
      return manifestYaml(form, base)
    } catch {
      return ''
    }
  }, [form, base])

  const save = async () => {
    setSaving(true)
    setErrors({})
    try {
      const body = buildRequest(form, base?.spec)
      if (editing) await apiPut(scheduleApi(params.namespace as string, params.name as string), body)
      else await apiPost('/api/schedules', body)
      navigate('/schedules')
    } catch (e) {
      if (e instanceof ApiError && e.field) {
        const target = formFieldFor(e.field)
        setErrors({ [target]: target ? fieldMessage(e.message, e.field) : e.message })
      } else {
        setErrors({ '': e instanceof Error ? e.message : 'Saving failed' })
      }
    } finally {
      setSaving(false)
    }
  }

  const title = editing ? `Edit ${params.name}` : 'New schedule'
  const header = (
    <PageHeader icon={CalendarClock} title={title} subtitle="A Trigger with a schedule source: save it through the gateway, or copy the YAML and commit it to Git">
      <Link to="/schedules" className="inline-flex items-center gap-1 text-sm text-gray-400 hover:text-white">
        <ArrowLeft className="w-4 h-4" aria-hidden /> Schedules
      </Link>
    </PageHeader>
  )

  if (loading) return <div>{header}<div className="flex justify-center py-12"><Spinner /></div></div>
  if (loadError) return <div>{header}<ErrorBanner>Failed to load the schedule: {loadError}</ErrorBanner></div>
  if (managedBy === 'git') {
    return (
      <div>
        {header}
        <div data-testid="managed-in-git" className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-sm text-sky-200">
          <GitBranch className="inline w-4 h-4 mr-1" aria-hidden />
          {params.namespace}/{params.name} is managed in Git: change it there. The gateway refuses edits to it.
        </div>
      </div>
    )
  }

  return (
    <div>
      {header}
      {errors[''] && <div className="mb-4"><ErrorBanner>{sanitizeText(errors[''])}</ErrorBanner></div>}

      <div className="grid gap-6 lg:grid-cols-2">
        <form className="space-y-4 bg-roundtable-slate border border-roundtable-steel rounded-xl p-5"
          onSubmit={(e) => { e.preventDefault(); void save() }}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="schedule-name" label="Name" error={errors.name}>
              <TextInput id="schedule-name" size="sm" error={errors.name} value={form.name} disabled={editing}
                placeholder="morning-digest" onChange={(e) => set('name', e.target.value)} />
            </Field>
            <Field id="schedule-namespace" label="Namespace" error={errors.namespace}>
              <TextInput id="schedule-namespace" size="sm" error={errors.namespace} value={form.namespace} disabled={editing}
                onChange={(e) => set('namespace', e.target.value)} />
            </Field>
          </div>

          <Field id="schedule-table" label="Table" error={errors.table}
            hint={form.kind === 'mission' ? 'A mission target needs a table.' : 'Optional: by default the target Chain\'s or knight\'s table.'}>
            <SelectInput id="schedule-table" size="sm" error={errors.table} value={form.table} onChange={(e) => set('table', e.target.value)}>
              <option value="">No table</option>
              {[...new Set([...tables, ...(form.table ? [form.table] : [])])].sort().map((t) => <option key={t} value={t}>{t}</option>)}
            </SelectInput>
          </Field>

          <div>
            <span className="block text-xs font-medium text-gray-400 mb-1">Target</span>
            <div role="radiogroup" aria-label="Target kind" className="flex flex-wrap gap-2">
              <KindButton kind="knight" current={form.kind} onSelect={setKind} icon={<Shield className="w-4 h-4" aria-hidden />}>Task to a knight</KindButton>
              <KindButton kind="chain" current={form.kind} onSelect={setKind} icon={<Link2 className="w-4 h-4" aria-hidden />}>Chain</KindButton>
              <KindButton kind="mission" current={form.kind} onSelect={setKind} icon={<Target className="w-4 h-4" aria-hidden />}>Mission</KindButton>
            </div>
            {errors.kind && <p role="alert" data-testid="error-schedule-kind" className="mt-1 text-xs text-red-300">{sanitizeText(errors.kind)}</p>}
          </div>

          {form.kind === 'knight' && (
            <>
              <Field id="schedule-knight" label="Knight" error={errors.knight}>
                {knights.length > 0 ? (
                  <SelectInput id="schedule-knight" size="sm" error={errors.knight} value={form.knight} onChange={(e) => set('knight', e.target.value)}>
                    <option value="">Choose a knight…</option>
                    {knights.map((k) => <option key={k} value={k}>{k}</option>)}
                  </SelectInput>
                ) : (
                  <TextInput id="schedule-knight" size="sm" error={errors.knight} value={form.knight} placeholder="galahad"
                    onChange={(e) => set('knight', e.target.value)} />
                )}
              </Field>
              <Field id="schedule-task" label="Task" error={errors.task} hint="A Go template: .Event.Time is the scheduled time.">
                <TextArea id="schedule-task" rows={5} size="sm" error={errors.task} className="font-mono" value={form.task}
                  onChange={(e) => set('task', e.target.value)} />
              </Field>
            </>
          )}

          {form.kind === 'chain' && (
            <>
              <Field id="schedule-chain" label="Chain" error={errors.chain}>
                {chainNames.length > 0 ? (
                  <SelectInput id="schedule-chain" size="sm" error={errors.chain} value={form.chain} onChange={(e) => set('chain', e.target.value)}>
                    <option value="">Choose a Chain…</option>
                    {chainNames.map((c) => <option key={c} value={c}>{c}</option>)}
                  </SelectInput>
                ) : (
                  <TextInput id="schedule-chain" size="sm" error={errors.chain} value={form.chain} placeholder="daily-digest"
                    onChange={(e) => set('chain', e.target.value)} />
                )}
              </Field>
              <Field id="schedule-input" label="Input (optional)" error={errors.input} hint="A Go template rendered into the run's input; empty keeps the Chain's own.">
                <TextArea id="schedule-input" rows={3} size="sm" error={errors.input} className="font-mono" value={form.input}
                  onChange={(e) => set('input', e.target.value)} />
              </Field>
            </>
          )}

          {form.kind === 'mission' && (
            <>
              <Field id="schedule-objective" label="Objective" error={errors.objective} hint="A Go template, like a task.">
                <TextArea id="schedule-objective" rows={4} size="sm" error={errors.objective} className="font-mono" value={form.objective}
                  onChange={(e) => set('objective', e.target.value)} />
              </Field>
              <Field id="schedule-budget" label="Cost budget (USD)" error={errors.costBudgetUSD}>
                <TextInput id="schedule-budget" size="sm" error={errors.costBudgetUSD} value={form.costBudgetUSD} inputMode="decimal"
                  onChange={(e) => set('costBudgetUSD', e.target.value)} />
              </Field>
            </>
          )}

          <Field id="schedule-cron" label="Cron" error={errors.cron} hint="minute hour day-of-month month day-of-week, or @daily, @every 1h…">
            <TextInput id="schedule-cron" size="sm" error={errors.cron} className="font-mono" value={form.cron}
              onChange={(e) => set('cron', e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-1.5" aria-label="Cron presets">
            {CRON_PRESETS.map((p) => (
              // eslint-disable-next-line no-restricted-syntax -- a cron preset chip
              <button key={p.cron} type="button" onClick={() => set('cron', p.cron)}
                // Stryker disable next-line ConditionalExpression,StringLiteral: preset chip highlight and style classes, style-only
                className={`rounded-full border px-2 py-0.5 text-xs ${form.cron === p.cron ? 'border-roundtable-gold/60 text-roundtable-gold' : 'border-roundtable-steel text-gray-400 hover:text-white'}`}>
                {p.label}
              </button>
            ))}
          </div>

          <Field id="schedule-timezone" label="Time zone" error={errors.timeZone}>
            <TextInput id="schedule-timezone" list="schedule-timezones" size="sm" error={errors.timeZone} value={form.timeZone} placeholder="UTC"
              onChange={(e) => set('timeZone', e.target.value)} />
            <datalist id="schedule-timezones">{zones.map((z) => <option key={z} value={z} />)}</datalist>
          </Field>

          <NextRunsPreview cron={form.cron} timeZone={form.timeZone} now={now} />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="schedule-concurrency" label="Concurrency policy" error={errors.concurrency}
              hint="When a run is still active: Allow another, Forbid (skip) or Replace it.">
              <SelectInput id="schedule-concurrency" size="sm" error={errors.concurrency} value={form.concurrency}
                onChange={(e) => set('concurrency', e.target.value as ConcurrencyPolicy)}>
                <option value="Allow">Allow</option>
                <option value="Forbid">Forbid</option>
                {form.kind === 'chain' && <option value="Replace">Replace</option>}
              </SelectInput>
            </Field>
            <Field id="schedule-suspend" label="State" error={errors.suspend}>
              <label className="flex items-center gap-2 py-2 text-sm text-gray-200">
                <input id="schedule-suspend" type="checkbox" checked={form.suspend} onChange={(e) => set('suspend', e.target.checked)} />
                Suspended (spec.suspend)
              </label>
            </Field>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <LinkButton to="/schedules">Cancel</LinkButton>
            <Button type="submit" tone="gold" disabled={saving}>
              <Save className="w-4 h-4" aria-hidden /> {saving ? 'Saving…' : editing ? 'Save changes' : 'Create schedule'}
            </Button>
          </div>
        </form>

        <section aria-label="YAML preview" className="lg:sticky lg:top-4 self-start bg-roundtable-slate border border-roundtable-steel rounded-xl">
          <div className="flex items-center justify-between border-b border-roundtable-steel px-4 py-2">
            <h2 className="text-sm font-medium text-white">YAML</h2>
            <CopyButton
              text={yaml}
              label="Copy YAML"
              disabled={!yaml}
              onError={() => setErrors((e) => ({ ...e, '': 'Copying to the clipboard failed; select the YAML and copy it instead.' }))}
            />
          </div>
          <pre data-testid="schedule-yaml" className="max-h-[70vh] overflow-auto p-4 text-xs text-gray-200 font-mono whitespace-pre">{yaml}</pre>
          <p className="border-t border-roundtable-steel px-4 py-2 text-xs text-gray-400">
            {editing
              ? <>The gateway's manifest after saving; it updates the <code>{CALLER_ANNOTATION}</code> annotation to the dashboard.</>
              : <>Commit it to Git, or save it: the gateway then adds the label <code>{GATEWAY_LABEL}: {GATEWAY_LABEL_VALUE}</code> and the <code>{CALLER_ANNOTATION}</code> annotation.</>}
          </p>
        </section>
      </div>
    </div>
  )
}
