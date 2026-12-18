import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { apiGetText } from '../lib/api'
import { usePolledFetch } from '../hooks/usePolledFetch'
import { sanitizeText } from '../lib/untrusted'
import { mergePodLogs, podColor, podLogsUrl, shortPodName, type KnightPod, type KnightPodsResponse, type MergedLogLine } from '../lib/podLogs'
import { Spinner, Button } from './ui'

/** Picker value for the merged view of every pod. */
export const ALL_PODS = '__all__'

interface Props {
  knightName: string
}

type LogsState =
  | { kind: 'single'; pod: string; container: string; text: string }
  | { kind: 'all'; container: string; lines: MergedLogLine[]; errors: { pod: string; message: string }[]; skipped: string[] }

const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Unknown error')

interface PodEntry {
  name: string
  containers: string[]
}

/** Encodes the pod list as a string so effects only re-run when the set (or its containers) changes. */
const podSignature = (pods: KnightPod[]) =>
  pods.map((p) => `${p.name}|${p.containers.map((c) => c.name).join('+')}`).join(';')

const parseSignature = (sig: string): PodEntry[] =>
  sig
    ? sig.split(';').map((s) => {
        const [name, cs] = s.split('|')
        // Stryker disable next-line ArrayDeclaration: a pod without containers is skipped for any named container either way
        return { name, containers: cs ? cs.split('+') : [] }
      })
    : []

/**
 * Pod logs for one knight (#218): pick a pod (default: the pod with the most
 * recent activity), a container and the previous (crashed) instance, or merge
 * every pod's tail into one stream with per-pod prefixes and colours.
 */
export function PodLogsViewer({ knightName }: Props) {
  const podsRes = usePolledFetch<KnightPodsResponse | null>(`/api/fleet/${encodeURIComponent(knightName)}/pods`, 0, null)
  const pods = useMemo(() => (podsRes.error ? [] : podsRes.data?.pods ?? []), [podsRes.data, podsRes.error])
  const podsError = podsRes.error
  const refreshPods = podsRes.refresh
  const [selected, setSelected] = useState<string>('')
  const [container, setContainer] = useState<string>('')
  // Stryker disable next-line BooleanLiteral: the mount effect below resets it to false, so the initial value is never seen
  const [previous, setPrevious] = useState(false)
  const [logs, setLogs] = useState<LogsState | null>(null)
  const [logsError, setLogsError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  // Bumped by Refresh to re-fetch logs even when the pod set is unchanged.
  const [refreshTick, setRefreshTick] = useState(0)
  // Drops responses of superseded requests (pod switched mid-fetch).
  const reqId = useRef(0)

  useEffect(() => {
    setSelected('')
    setContainer('')
    setPrevious(false)
    setLogs(null)
  }, [knightName])

  // Keep the selection when it is still listed, else pick the default pod.
  const podsData = podsRes.error ? null : podsRes.data
  useEffect(() => {
    if (!podsData) return
    setSelected((cur) => (cur === ALL_PODS || podsData.pods.some((p) => p.name === cur) ? cur : podsData.default ?? podsData.pods[0]?.name ?? ''))
  }, [podsData])

  const pod = pods.find((p) => p.name === selected)
  // Stable dependency so a pod-list reload only refetches when the set changes.
  const podSig = podSignature(pods)
  const podIndex = useMemo(() => new Map(pods.map((p, i) => [p.name, i])), [pods])

  // Reset the container when it isn't in the newly selected pod.
  useEffect(() => {
    if (container && pod && !pod.containers.some((c) => c.name === container)) setContainer('')
  }, [pod, container])

  const fetchLogs = useCallback(async () => {
    if (!selected) return
    // Stryker disable next-line UpdateOperator: ids only need to be unique per request; counting down is equivalent
    const id = ++reqId.current
    setLoading(true)
    setLogsError(null)
    try {
      if (selected === ALL_PODS) {
        const entries = parseSignature(podSig)
        // Pods without the selected container are skipped instead of answering 400.
        const targets = entries.filter((e) => !container || e.containers.includes(container))
        const skipped = entries.filter((e) => container && !e.containers.includes(container)).map((e) => e.name)
        const results = await Promise.allSettled(
          targets.map((t) => apiGetText(podLogsUrl(knightName, { pod: t.name, container, previous, timestamps: true }))),
        )
        if (id !== reqId.current) return
        const streams: { pod: string; text: string }[] = []
        const errors: { pod: string; message: string }[] = []
        results.forEach((r, i) => {
          if (r.status === 'fulfilled') streams.push({ pod: targets[i].name, text: r.value })
          else errors.push({ pod: targets[i].name, message: errMsg(r.reason) })
        })
        setLogs({ kind: 'all', container, lines: mergePodLogs(streams), errors, skipped })
      } else {
        const text = await apiGetText(podLogsUrl(knightName, { pod: selected, container, previous }))
        if (id !== reqId.current) return
        // Stryker disable next-line StringLiteral: the kind tag of a single-pod result is only compared against 'all'
        setLogs({ kind: 'single', pod: selected, container, text })
      }
    } catch (e) {
      if (id !== reqId.current) return
      // Stryker disable next-line CallExpression: the error view hides logs, and the next successful fetch replaces them
      setLogs(null)
      setLogsError(errMsg(e))
    } finally {
      if (id === reqId.current) setLoading(false)
    }
  }, [knightName, selected, container, previous, podSig])

  useEffect(() => {
    fetchLogs()
  }, [fetchLogs, refreshTick])

  // Containers offered: the selected pod's, or the union across pods.
  const containers = useMemo(() => {
    const src = selected === ALL_PODS ? pods : pod ? [pod] : []
    return [...new Set(src.flatMap((p) => p.containers.map((c) => c.name)))]
  }, [selected, pods, pod])

  if (podsError) {
    return <p className="text-xs text-red-400">Error: {sanitizeText(podsError)}</p>
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <label className="flex items-center gap-1 text-gray-400">
          Pod
          <select
            aria-label="Pod"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            className="bg-roundtable-navy border border-roundtable-steel rounded px-1.5 py-0.5 text-gray-200"
          >
            {pods.length === 0 && <option value="">No pods</option>}
            {pods.map((p) => (
              <option key={p.name} value={p.name}>
                {shortPodName(p.name, knightName)}
                {p.ready ? '' : ` (${p.phase.toLowerCase() || 'not ready'})`}
                {p.restarts > 0 ? ` ↻${p.restarts}` : ''}
              </option>
            ))}
            {pods.length > 1 && <option value={ALL_PODS}>All pods (merged)</option>}
          </select>
        </label>
        {containers.length > 1 && (
          <label className="flex items-center gap-1 text-gray-400">
            Container
            <select
              aria-label="Container"
              value={container}
              onChange={(e) => setContainer(e.target.value)}
              className="bg-roundtable-navy border border-roundtable-steel rounded px-1.5 py-0.5 text-gray-200"
            >
              <option value="">default</option>
              {containers.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
        )}
        <label className="flex items-center gap-1 text-gray-400" title="Logs of the previous (crashed) container instance">
          <input type="checkbox" checked={previous} onChange={(e) => setPrevious(e.target.checked)} />
          Previous
        </label>
        <span className="ml-auto text-gray-400">Last 100 lines{selected === ALL_PODS ? ' per pod' : ''}</span>
        <Button
          tone="link"
          size="sm"
          onClick={() => {
            // One logs request: the tick triggers it; a changed pod set refetches via podSig.
            refreshPods()
            // Stryker disable next-line ArithmeticOperator: any change of the tick re-runs the fetch effect
            setRefreshTick((t) => t + 1)
          }}
        >
          Refresh
        </Button>
      </div>

      {loading ? (
        <div className="text-center py-4">
          <div className="flex justify-center mb-2"><Spinner size="sm" /></div>
          <p className="text-gray-400 text-xs">Loading logs...</p>
        </div>
      ) : logsError ? (
        <pre data-testid="pod-logs" className="text-xs text-red-400 font-mono whitespace-pre-wrap break-words">
          Error: {sanitizeText(logsError)}
        </pre>
      ) : logs?.kind === 'all' ? (
        <pre data-testid="pod-logs" className="text-xs text-gray-300 font-mono overflow-x-auto max-h-[300px] overflow-y-auto whitespace-pre-wrap break-words">
          {logs.skipped.map((p) => (
            // Stryker disable next-line StringLiteral: React key only
            <span key={`skip-${p}`} className="block text-gray-400">
              <span className={podColor(podIndex.get(p) ?? 0)}>[{shortPodName(p, knightName)}]</span> skipped: no container &quot;{logs.container}&quot;
            </span>
          ))}
          {logs.errors.map((e) => (
            // Stryker disable next-line StringLiteral: React key only
            <span key={`err-${e.pod}`} className="block text-red-400">
              <span className={podColor(podIndex.get(e.pod) ?? 0)}>[{shortPodName(e.pod, knightName)}]</span> Error: {sanitizeText(e.message)}
            </span>
          ))}
          {logs.lines.length === 0 && logs.errors.length === 0 && 'No logs available'}
          {logs.lines.map((l, i) => (
            <span key={i} className="block">
              <span className={podColor(podIndex.get(l.pod) ?? 0)}>[{shortPodName(l.pod, knightName)}]</span> {sanitizeText(l.text)}
            </span>
          ))}
        </pre>
      ) : (
        <pre data-testid="pod-logs" className="text-xs text-gray-300 font-mono overflow-x-auto max-h-[300px] overflow-y-auto whitespace-pre-wrap break-words">
          {sanitizeText(logs?.text) || 'No logs available'}
        </pre>
      )}
    </div>
  )
}
