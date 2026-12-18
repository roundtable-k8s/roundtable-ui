import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Workflow, ExternalLink } from 'lucide-react'
import { usePolledFetch } from '../hooks/usePolledFetch'
import { useUrlParam } from '../hooks/useUrlParam'
import { PageHeader, RefreshButton, ListState, PhaseBadge, Badge, DataTable } from '../components/ui'
import type { Tone } from '../lib/tone'
import { TraceLink } from '../components/TraceLink'
import { UntrustedText } from '../components/UntrustedText'
import { sanitizeText } from '../lib/untrusted'
import {
  RUN_PHASES, RUN_SOURCES, ageLabel, issueUrl, runRows, runsUrl,
  type GatewayRun,
} from '../lib/runs'

const POLL_MS = 10_000
const SOURCE_OPTIONS = ['all', ...RUN_SOURCES] as const

// Stryker disable next-line ObjectLiteral,StringLiteral: tone colours only; the source name is asserted by the tests
const SOURCE_TONES: Record<string, Tone> = { gateway: 'blue', trigger: 'purple', pickup: 'emerald' }

function SourceBadge({ source }: { source?: string }) {
  if (!source) return <span className="text-gray-400">—</span>
  return (
    // Stryker disable next-line LogicalOperator,StringLiteral: tone colour only; the source name is asserted by the tests
    <Badge tone={SOURCE_TONES[source] ?? 'gray'} className="font-medium">{sanitizeText(source)}</Badge>
  )
}

function IssueCell({ run }: { run: GatewayRun }) {
  if (!run.issue) return <span className="text-gray-400">—</span>
  const num = Number.isInteger(run.issue.number) ? `#${run.issue.number}` : ''
  const label = `${sanitizeText(run.issue.repo)}${num}`
  const href = issueUrl(run.issue)
  if (!href) return <span className="text-gray-300">{label}</span>
  return (
    <a href={href} target="_blank" rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-roundtable-gold hover:underline">
      {label} <ExternalLink className="w-3 h-3" aria-hidden />
    </a>
  )
}

/** Running runs show how long they have been running; others show their age. */
function runAge(run: GatewayRun): string {
  if (run.phase === 'Running' && run.runningSeconds != null) return `running ${ageLabel(run.runningSeconds)}`
  return ageLabel(run.ageSeconds)
}

export function RunsTable({ runs }: { runs: GatewayRun[] }) {
  return (
    <DataTable label="Runs" columns={[
      // Stryker disable next-line StringLiteral: a column key only names the header cell in React; the header text is asserted by the tests
      { key: 'chain', header: 'Chain' },
      // Stryker disable next-line StringLiteral: a column key only names the header cell in React; the header text is asserted by the tests
      { key: 'phase', header: 'Phase' },
      // Stryker disable next-line StringLiteral: a column key only names the header cell in React; the header text is asserted by the tests
      { key: 'source', header: 'Source' },
      // Stryker disable next-line StringLiteral: a column key only names the header cell in React; the header text is asserted by the tests
      { key: 'age', header: 'Age' },
      // Stryker disable next-line StringLiteral: a column key only names the header cell in React; the header text is asserted by the tests
      { key: 'issue', header: 'Issue' },
      // Stryker disable next-line StringLiteral: a column key only names the header cell in React; the header text is asserted by the tests
      { key: 'trace', header: 'Trace' },
    ]}>
          {runs.map((r) => (
            // Stryker disable next-line LogicalOperator,StringLiteral: the row key is only React's identity for the row; no visible effect
            <tr key={`${r.namespace ?? ''}/${r.run}`} className="border-b border-roundtable-steel/50 last:border-0">
              <td className="px-4 py-2">
                {r.chain
                  ? <Link to={`/chains?chain=${encodeURIComponent(r.chain)}`} className="text-roundtable-gold hover:underline">{sanitizeText(r.chain)}</Link>
                  : <span className="text-gray-400">—</span>}
                <UntrustedText text={r.run} as="div" className="text-xs text-gray-400 font-mono" />
              </td>
              <td className="px-4 py-2">{r.phase ? <PhaseBadge phase={sanitizeText(r.phase)} /> : <span className="text-gray-400">—</span>}</td>
              <td className="px-4 py-2"><SourceBadge source={r.source} /></td>
              <td className="px-4 py-2 tabular-nums text-gray-300 whitespace-nowrap">{runAge(r)}</td>
              <td className="px-4 py-2"><IssueCell run={r} /></td>
              <td className="px-4 py-2"><TraceLink traceId={r.traceId} /></td>
            </tr>
          ))}
    </DataTable>
  )
}

export function RunsPage() {
  const [source, setSource] = useUrlParam('source', 'all', SOURCE_OPTIONS)
  const [phase, setPhase] = useUrlParam('phase', '', RUN_PHASES)
  // Stryker disable next-line StringLiteral: only 'true' is read, and useUrlParams drops an empty value, so the default's text is unobservable
  const [activeParam, setActive] = useUrlParam('active', '', ['true'])
  const active = activeParam === 'true'

  // Stryker disable next-line ObjectLiteral,ArrayDeclaration: the placeholder before the first response; runRows turns any placeholder into no rows
  const { data, loading, error, updatedAt, refresh } = usePolledFetch<unknown>(runsUrl(source, active, phase), POLL_MS, { runs: [] })
  const all = useMemo(() => runRows(data), [data])
  const rows = useMemo(() => (phase ? all.filter((r) => r.phase === phase) : all), [all, phase])

  // Stryker disable next-line StringLiteral: a class name for the select's look
  const selectClass = 'bg-roundtable-navy border border-roundtable-steel rounded-lg px-3 py-1.5 text-sm text-gray-200'
  return (
    <div>
      <PageHeader icon={Workflow} title="Runs" subtitle="Chain runs of every source: gateway, trigger and pickup">
        <RefreshButton onClick={refresh} loading={loading} updatedAt={updatedAt} />
      </PageHeader>

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <label className="text-sm text-gray-400 flex items-center gap-2">
          Source
          <select aria-label="Source" className={selectClass} value={source} onChange={(e) => setSource(e.target.value)}>
            {SOURCE_OPTIONS.map((s) => <option key={s} value={s}>{s === 'all' ? 'All sources' : s}</option>)}
          </select>
        </label>
        <label className="text-sm text-gray-400 flex items-center gap-2">
          Phase
          <select aria-label="Phase" className={selectClass} value={phase} onChange={(e) => setPhase(e.target.value)}>
            <option value="">All phases</option>
            {RUN_PHASES.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <label className="text-sm text-gray-400 flex items-center gap-2">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked ? 'true' : '')} />
          Active only
        </label>
      </div>

      <ListState
        loading={loading}
        error={error}
        count={rows.length}
        what="runs"
        emptyTitle="No runs"
        emptySub="No chain runs match these filters."
        icon={Workflow}
        onRetry={refresh}
      >
        <RunsTable runs={rows} />
      </ListState>
    </div>
  )
}
