import { useId, useMemo, useState } from 'react'
import { useRoundTables } from '../hooks/useTables'
import { useCards } from '../hooks/useCards'
import { validateMissionForm, firstInvalidStep, stepOfField } from '../lib/missionForm'
import { Target, ArrowLeft, Rocket, Brain, Settings } from 'lucide-react'
import { apiPost } from '../lib/api'
import { Modal, ErrorBanner, Field, TextInput, TextArea, SelectInput, Button } from '../components/ui'

interface MissionForm {
  name: string
  objective: string
  table: string
  costBudgetUSD: string
  ttl: string
  timeout: string
  /** Knights picked as a hint to the planner. */
  hintKnights: string[]
  // Advanced options
  successCriteria: string
  briefing: string
  cleanupPolicy: 'Delete' | 'Retain'
  recruitExisting: boolean
  retainResults: boolean
  // Planner options
  planner: {
    knightRef: string
    timeout: string
    context: string
    allowSkillGeneration: boolean
    maxChains: string
    maxKnights: string
  }
}

const INITIAL_FORM: MissionForm = {
  name: '',
  objective: '',
  table: '',
  costBudgetUSD: '1.00',
  ttl: '3600',
  timeout: '1800',
  hintKnights: [],
  successCriteria: '',
  briefing: '',
  cleanupPolicy: 'Delete',
  recruitExisting: true,
  retainResults: true,
  planner: {
    knightRef: '',
    timeout: '300',
    context: '',
    allowSkillGeneration: false,
    maxChains: '5',
    maxKnights: '10',
  },
}

interface MissionWizardProps {
  /** The table selected in the page's table filter, preselected. */
  defaultTable?: string
  onClose: () => void
  onCreated: () => void
}

export function MissionWizard({ onClose, onCreated, defaultTable = '' }: MissionWizardProps) {
  const blockedHintId = useId()
  const [form, setForm] = useState<MissionForm>({ ...INITIAL_FORM, table: defaultTable })
  const [step, setStep] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const roundTables = useRoundTables()
  const tables = useMemo(() => roundTables.map(t => t.name).sort(), [roundTables])
  const { cards } = useCards()
  // The only table is the table when none is chosen.
  const table = form.table || (tables.length === 1 ? tables[0] : '')
  const tableInfo = roundTables.find(t => t.name === table)
  const knightOptions = useMemo(() => {
    const out: { name: string; domain?: string; description?: string }[] = []
    for (const c of cards.values()) {
      if (!table || c.table !== table) continue
      // Stryker disable next-line ArrayDeclaration: the fallback list is only read by includes('planner') and includes('mission'), which a one-entry list of another text does not match either
      const tags = c.card.roundtable.tags ?? []
      if (c.knight === tableInfo?.plannerKnight || tags.includes('planner') || tags.includes('mission')) continue
      out.push({ name: c.knight, domain: c.card.roundtable.domain, description: c.card.description })
    }
    return out.sort((a, b) => a.name.localeCompare(b.name))
  }, [cards, table, tableInfo?.plannerKnight])
  const plannerOptions = useMemo(() => {
    const names = new Set<string>()
    for (const c of cards.values()) if (c.table === table) names.add(c.knight)
    if (form.planner.knightRef) names.add(form.planner.knightRef)
    return [...names].sort()
  }, [cards, table, form.planner.knightRef])
  const errors = validateMissionForm({ ...form, table })
  const invalidStep = firstInvalidStep(errors)
  const touch = (key: string) => setTouched(t => (t[key] ? t : { ...t, [key]: true }))
  const shown = (key: string) => (touched[key] ? errors[key] : undefined)
  const errId = (key: string) => `wiz-err-${key.replace(/\./g, '-')}`
  /** Message and error-element id of a field, shown once it is touched (for Field and the controls). */
  const err = (key: string) => ({ error: shown(key), errorId: errId(key) })

  const updateField = <K extends keyof MissionForm>(key: K, value: MissionForm[K]) => {
    setForm(f => ({ ...f, [key]: value }))
    touch(key as string)
  }

  const updatePlanner = <K extends keyof MissionForm['planner']>(key: K, value: MissionForm['planner'][K]) => {
    setForm(f => ({ ...f, planner: { ...f.planner, [key]: value } }))
    touch(`planner.${key}`)
  }

  const changeTable = (value: string) => {
    // Picks and the planner knight belong to the old table.
    setForm(f => ({ ...f, table: value, hintKnights: [], planner: { ...f.planner, knightRef: '' } }))
    touch('table')
  }

  const toggleKnight = (name: string) => {
    setForm(f => ({
      ...f,
      hintKnights: f.hintKnights.includes(name) ? f.hintKnights.filter(k => k !== name) : [...f.hintKnights, name],
    }))
  }

  const handleSubmit = async () => {
    // Stryker disable next-line ConditionalExpression,EqualityOperator: defensive guard; the submit button and step buttons are disabled while a step is invalid, so the UI cannot reach it
    if (invalidStep >= 0) return
    setSubmitting(true)
    setError(null)
    try {
      const body: any = {
        name: form.name,
        objective: form.objective,
        roundTableRef: { name: table },
        costBudgetUSD: form.costBudgetUSD.trim(),
        ttlSeconds: Number(form.ttl),
        timeoutSeconds: Number(form.timeout),
        metaMission: true,
        successCriteria: form.successCriteria || undefined,
        briefing: form.briefing || undefined,
        cleanupPolicy: form.cleanupPolicy,
        recruitExisting: form.recruitExisting || form.hintKnights.length > 0,
        retainResults: form.retainResults,
      }

      const hint = form.hintKnights.length > 0
        ? `Use these existing knights in the plan: ${form.hintKnights.join(', ')}.`
        : ''
      const context = [hint, form.planner.context.trim()].filter(Boolean).join('\n\n')
      body.planner = {
        // omitted -> the operator uses the table's planner
        // Stryker disable next-line MethodExpression: defensive trim; the value comes from a select of knight names, so the UI cannot produce surrounding whitespace
        knightRef: form.planner.knightRef.trim() ? { name: form.planner.knightRef.trim() } : undefined,
        timeoutSeconds: Number(form.planner.timeout),
        context: context || undefined,
        allowSkillGeneration: form.planner.allowSkillGeneration,
        maxChains: Number(form.planner.maxChains),
        maxKnights: Number(form.planner.maxKnights),
      }

      await apiPost('/api/missions', body)
      onCreated()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create mission')
    } finally {
      setSubmitting(false)
    }
  }

  const steps = [
    { title: 'Basics', valid: !Object.keys(errors).some(k => stepOfField(k) === 0) },
    // Stryker disable next-line ArrowFunction: no field belongs to step 1, so Knights is valid with or without the filter
    { title: 'Knights', valid: !Object.keys(errors).some(k => stepOfField(k) === 1) },
    { title: 'Advanced', valid: !Object.keys(errors).some(k => stepOfField(k) === 2) },
    // Stryker disable next-line BooleanLiteral: the flag of the last step is never read (Next is not shown on Review and its tab carries no error hint)
    { title: 'Review', valid: true },
  ]

  // Stryker disable StringLiteral,ConditionalExpression,EqualityOperator: the tab colours are styling only; the current step is asserted through aria-current and the completed ones through their accessible name
  const stepClass = (i: number) =>
    `w-full text-center text-xs py-2 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
      i === step
        ? 'bg-roundtable-gold/20 text-roundtable-gold border border-roundtable-gold/30'
        : i < step
        ? 'bg-green-500/10 text-green-400 border border-green-500/20'
        : 'bg-roundtable-steel/30 text-gray-400 border border-roundtable-steel'
    }`
  // Stryker restore StringLiteral,ConditionalExpression,EqualityOperator

  // Stryker disable StringLiteral: the Knights step and Review cannot be reached without a table (Basics blocks them), so these fallback texts never show
  const tableLabel = table || 'the table'
  const reviewTable = table || '(none)'
  // Stryker restore StringLiteral
  const noKnightsText = table
    ? `No knights to pick in ${table}.`
    // Stryker disable next-line StringLiteral: step 1 cannot be reached without a table (Basics blocks it), so this text never shows
    : 'Choose a table first.'

  // The planner fields start valid and typing already marks them touched, so a blur alone never reveals an error.
  // Stryker disable StringLiteral,ArrowFunction: a blur on a field that starts valid has nothing to reveal
  const blurTouch = {
    costBudgetUSD: () => touch('costBudgetUSD'),
    ttl: () => touch('ttl'),
    plannerTimeout: () => touch('planner.timeout'),
    plannerMaxChains: () => touch('planner.maxChains'),
    plannerMaxKnights: () => touch('planner.maxKnights'),
  }
  // Stryker restore StringLiteral,ArrowFunction

  // Stryker disable next-line ConditionalExpression,EqualityOperator: defensive; the Review step cannot be on screen while a step is invalid, because the step buttons are disabled and Next only walks forward from valid steps
  const dispatchDisabled = submitting || invalidStep >= 0

  return (
    <Modal onClose={onClose} closeOnEscape={false} title="Create Mission" icon={<Target className="w-5 h-5 text-roundtable-gold" />}>
        {/* Step indicators */}
        <span id={blockedHintId} className="sr-only">Fix the earlier step first</span>
        <ol aria-label="Mission steps" className="flex items-center gap-2 px-6 pt-4">
          {steps.map((s, i) => {
            const blocked = invalidStep >= 0 && i > invalidStep
            return (
              <li key={s.title} className="flex-1">
                {/* eslint-disable-next-line no-restricted-syntax -- a step-indicator tab, not an action button */}
                <button
                  type="button"
                  onClick={() => setStep(i)}
                  disabled={blocked}
                  aria-current={i === step ? 'step' : undefined}
                  title={blocked ? 'Fix the earlier step first' : undefined}
                  aria-describedby={blocked ? blockedHintId : undefined}
                  className={stepClass(i)}
                >
                  {s.title}
                  {i < steps.length - 1 && (
                    <span className="sr-only"> {s.valid ? (i < step ? '(complete)' : '') : '(has errors)'}</span>
                  )}
                </button>
              </li>
            )
          })}
        </ol>

        {/* Step content */}
        <div className="p-6 space-y-4">
          {step === 0 && (
            <>
              <Field id="wiz-mission-name" label="Mission Name" size="sm" {...err('name')}>
                <TextInput id="wiz-mission-name"
                  value={form.name}
                  onChange={e => updateField('name', e.target.value)}
                  onBlur={() => touch('name')}
                  {...err('name')}
                  placeholder="e.g. code-review-sprint"
                />
                </Field>
              <Field id="wiz-objective" label="Objective" size="sm" {...err('objective')}>
                <TextArea id="wiz-objective"
                  value={form.objective}
                  onChange={e => updateField('objective', e.target.value)}
                  onBlur={() => touch('objective')}
                  {...err('objective')}
                  placeholder="Describe the mission objective..."
                  rows={3}
                  className="resize-none"
                />
                </Field>
              <Field id="wiz-roundtable-reference" label="Table" size="sm" {...err('table')}>
                {tables.length > 0 ? (
                  <SelectInput id="wiz-roundtable-reference"
                    value={table}
                    onChange={e => changeTable(e.target.value)}
                    onBlur={() => touch('table')}
                    {...err('table')}
                  >
                    <option value="">Choose a table…</option>
                    {table && !tables.includes(table) && <option value={table}>{table}</option>}
                    {tables.map(t => <option key={t} value={t}>{t}</option>)}
                  </SelectInput>
                ) : (
                  <TextInput id="wiz-roundtable-reference"
                    value={table}
                    onChange={e => changeTable(e.target.value)}
                    onBlur={() => touch('table')}
                    {...err('table')}
                    placeholder="e.g. fleet-a"
                  />
                )}
              </Field>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Field id="wiz-cost-budget" label="Cost Budget (USD)" size="sm" {...err('costBudgetUSD')}>
                  <TextInput id="wiz-cost-budget"
                    value={form.costBudgetUSD}
                    onChange={e => updateField('costBudgetUSD', e.target.value)}
                    onBlur={blurTouch.costBudgetUSD}
                    {...err('costBudgetUSD')}
                  />
                  </Field>
                <Field id="wiz-ttl" label="TTL (seconds)" size="sm" {...err('ttl')}>
                  <TextInput id="wiz-ttl"
                    type="number"
                    value={form.ttl}
                    onChange={e => updateField('ttl', e.target.value)}
                    onBlur={blurTouch.ttl}
                    {...err('ttl')}
                  />
                  </Field>
                <Field id="wiz-timeout" label="Timeout (seconds)" size="sm" {...err('timeout')}>
                  <TextInput id="wiz-timeout"
                    type="number"
                    value={form.timeout}
                    onChange={e => updateField('timeout', e.target.value)}
                    onBlur={() => touch('timeout')}
                    {...err('timeout')}
                  />
                  </Field>
              </div>
            </>
          )}

          {step === 1 && (
            <fieldset className="space-y-2">
              <legend className="text-sm text-gray-400 mb-2">
                Optional: pick knights of {tableLabel} for the planner to use. It still builds the steps.
              </legend>
              {knightOptions.length === 0 && (
                <p className="text-sm text-gray-400">{noKnightsText}</p>
              )}
              {knightOptions.map(k => {
                const id = `wiz-knight-${k.name}`
                return (
                  <div key={k.name} className="flex items-start gap-2 p-2 bg-roundtable-navy/50 border border-roundtable-steel rounded-lg">
                    <input
                      type="checkbox"
                      id={id}
                      checked={form.hintKnights.includes(k.name)}
                      onChange={() => toggleKnight(k.name)}
                      className="w-4 h-4 mt-0.5 rounded border-roundtable-steel bg-roundtable-navy"
                    />
                    <label htmlFor={id} className="text-sm text-gray-300">
                      <span className="text-white">{k.name}</span>
                      {k.domain && <span className="text-roundtable-gold"> · {k.domain}</span>}
                      {k.description && <span className="block text-xs text-gray-400">{k.description}</span>}
                    </label>
                  </div>
                )
              })}
            </fieldset>
          )}

          {step === 2 && (
            <>
              <div className="flex items-center gap-2 text-sm text-gray-300 mb-4">
                <Settings className="w-4 h-4 text-roundtable-gold" />
                <h3 className="font-medium">Advanced Options</h3>
              </div>

              {/* Success Criteria */}
              <Field id="wiz-success-criteria" label="Success Criteria (optional)" size="sm">
                <TextArea id="wiz-success-criteria"
                  value={form.successCriteria}
                  onChange={e => updateField('successCriteria', e.target.value)}
                  placeholder="Describe how to determine if the mission succeeded..."
                  rows={2}
                  className="resize-none"
                />
                </Field>

              {/* Briefing */}
              <Field id="wiz-briefing" label="Briefing (optional)" size="sm">
                <TextArea id="wiz-briefing"
                  value={form.briefing}
                  onChange={e => updateField('briefing', e.target.value)}
                  placeholder="Initial context and instructions for mission knights..."
                  rows={3}
                  className="resize-none"
                />
                </Field>

              {/* Cleanup Policy */}
              <Field id="wiz-cleanup-policy" label="Cleanup Policy" size="sm">
                <SelectInput id="wiz-cleanup-policy"
                  value={form.cleanupPolicy}
                  onChange={e => updateField('cleanupPolicy', e.target.value as 'Delete' | 'Retain')}
                >
                  <option value="Delete">Delete (remove resources after completion)</option>
                  <option value="Retain">Retain (keep resources for inspection)</option>
                </SelectInput>
                </Field>

              {/* Checkboxes */}
              <div className="space-y-2">
                <div className="flex items-center gap-2 p-2 bg-roundtable-navy/50 border border-roundtable-steel rounded-lg">
                  <input
                    type="checkbox"
                    id="recruitExisting"
                    checked={form.recruitExisting || form.hintKnights.length > 0}
                    disabled={form.hintKnights.length > 0}
                    onChange={e => updateField('recruitExisting', e.target.checked)}
                    className="w-4 h-4 rounded border-roundtable-steel bg-roundtable-navy"
                  />
                  <label htmlFor="recruitExisting" className="text-sm text-gray-300">
                    Use the table's existing knights
                  </label>
                </div>

                <div className="flex items-center gap-2 p-2 bg-roundtable-navy/50 border border-roundtable-steel rounded-lg">
                  <input
                    type="checkbox"
                    id="retainResults"
                    checked={form.retainResults}
                    onChange={e => updateField('retainResults', e.target.checked)}
                    className="w-4 h-4 rounded border-roundtable-steel bg-roundtable-navy"
                  />
                  <label htmlFor="retainResults" className="text-sm text-gray-300">
                    Retain results (copy to ConfigMap before cleanup)
                  </label>
                </div>
              </div>

              {/* Planner Configuration */}
                <div className="mt-6 p-4 bg-indigo-500/10 border border-indigo-500/20 rounded-lg space-y-3">
                  <div className="flex items-center gap-2 text-indigo-400 mb-2">
                    <Brain className="w-4 h-4" />
                    <h4 className="text-sm font-medium">Planner Configuration</h4>
                  </div>

                  <Field id="wiz-planner-knight" label="Planner Knight (optional)">
                    <SelectInput id="wiz-planner-knight"
                      value={form.planner.knightRef}
                      onChange={e => updatePlanner('knightRef', e.target.value)}
                      tone="indigo" size="sm"
                    >
                      <option value="">table planner (default)</option>
                      {plannerOptions.map(k => <option key={k} value={k}>{k}</option>)}
                    </SelectInput>
                    </Field>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <Field id="wiz-planner-timeout" label="Timeout (s)" {...err('planner.timeout')}>
                      <TextInput id="wiz-planner-timeout"
                        type="number"
                        min="60"
                        max="1800"
                        value={form.planner.timeout}
                        onChange={e => updatePlanner('timeout', e.target.value)}
                        onBlur={blurTouch.plannerTimeout}
                        {...err('planner.timeout')}
                        tone="indigo" size="sm"
                      />
                      </Field>
                    <Field id="wiz-max-chains" label="Max Chains" {...err('planner.maxChains')}>
                      <TextInput id="wiz-max-chains"
                        type="number"
                        min="1"
                        max="20"
                        value={form.planner.maxChains}
                        onChange={e => updatePlanner('maxChains', e.target.value)}
                        onBlur={blurTouch.plannerMaxChains}
                        {...err('planner.maxChains')}
                        tone="indigo" size="sm"
                      />
                      </Field>
                    <Field id="wiz-max-knights" label="Max Knights" {...err('planner.maxKnights')}>
                      <TextInput id="wiz-max-knights"
                        type="number"
                        min="1"
                        max="50"
                        value={form.planner.maxKnights}
                        onChange={e => updatePlanner('maxKnights', e.target.value)}
                        onBlur={blurTouch.plannerMaxKnights}
                        {...err('planner.maxKnights')}
                        tone="indigo" size="sm"
                      />
                      </Field>
                  </div>

                  <Field id="wiz-additional-context" label="Additional Context (optional)">
                    <TextArea id="wiz-additional-context"
                      value={form.planner.context}
                      onChange={e => updatePlanner('context', e.target.value)}
                      placeholder="Extra context for the planner..."
                      rows={2}
                      tone="indigo" size="sm" className="resize-none"
                    />
                    </Field>

                  <div className="flex items-center gap-2 p-2 bg-roundtable-navy/50 border border-indigo-500/30 rounded">
                    <input
                      type="checkbox"
                      id="allowSkillGeneration"
                      checked={form.planner.allowSkillGeneration}
                      onChange={e => updatePlanner('allowSkillGeneration', e.target.checked)}
                      className="w-4 h-4 rounded border-indigo-500/30 bg-roundtable-navy"
                    />
                    <label htmlFor="allowSkillGeneration" className="text-xs text-gray-300">
                      Allow skill generation (planner can create new skills)
                    </label>
                  </div>
                </div>
            </>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <h3 className="text-sm font-medium text-gray-300">Mission Summary</h3>
              <div className="bg-roundtable-navy rounded-lg p-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-gray-400">Name:</span>
                  <span className="text-white">{form.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Objective:</span>
                  <span className="text-white truncate ml-4">{form.objective}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">RoundTable:</span>
                  <span className="text-white">{reviewTable}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Budget:</span>
                  <span className="text-roundtable-gold">${form.costBudgetUSD}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Cleanup:</span>
                  <span className="text-white">{form.cleanupPolicy}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Retain Results:</span>
                  <span className="text-white">{form.retainResults ? 'Yes' : 'No'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Knights:</span>
                  <span className="text-white">{form.hintKnights.join(', ') || '(planner chooses)'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Plan:</span>
                  <span className="text-indigo-400">Planned (max {form.planner.maxChains} chains, {form.planner.maxKnights} knights)</span>
                </div>
              </div>

              {error && <ErrorBanner>{error}</ErrorBanner>}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between p-6 border-t border-roundtable-steel">
          <Button tone="ghost" onClick={() => step > 0 ? setStep(step - 1) : onClose()}>
            <ArrowLeft className="w-4 h-4" />
            {step > 0 ? 'Back' : 'Cancel'}
          </Button>

          {step < 3 ? (
            <Button
              tone="gold"
              onClick={() => setStep(step + 1)}
              disabled={!steps[step].valid}
            >
              Next
            </Button>
          ) : (
            <Button
              tone="gold"
              onClick={handleSubmit}
              disabled={dispatchDisabled}
            >
              <Rocket className="w-4 h-4" />
              {submitting ? 'Dispatching...' : 'Dispatch Mission'}
            </Button>
          )}
        </div>
    </Modal>
  )
}
