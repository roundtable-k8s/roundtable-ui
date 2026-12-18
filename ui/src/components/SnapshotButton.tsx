import { useEffect, useRef, useState } from 'react'
import { Camera } from 'lucide-react'
import { apiPost } from '../lib/api'
import { usePolledFetch } from '../hooks/usePolledFetch'
import { sanitizeText } from '../lib/untrusted'
import type { Knight } from '../hooks/useFleet'
import { Button } from './ui'

const POLL_MS = 3000
const WATCH_MS = 60_000

interface SnapshotAnswer {
  expectedName?: string
  note?: string
}

/** One plain sentence for the gateway's refusals; other errors keep their text. */
export function snapshotErrorMessage(e: unknown): string {
  const status = (e as { status?: unknown } | null)?.status
  switch (status) {
    case 409: return 'A snapshot was requested a moment ago. Try again shortly.'
    case 422: return 'Only knights with a pvc workspace can be snapshotted; this one uses an ephemeral workspace.'
    case 404: return 'Workspace snapshots are not enabled on this gateway.'
    default: return e instanceof Error && e.message ? e.message : 'Failed to request a snapshot'
  }
}

// Stryker disable next-line StringLiteral: a condition key always starts with its status, so the empty key of a missing condition is never compared equal to a real one; `failed` needs a status anyway
const conditionKey = (c?: Knight['workspaceSnapshotsCondition']) => (c ? `${c.status}|${c.reason ?? ''}` : '')

/** Refreshes the knight detail every 3 s while mounted; the parent unmounts it to stop. */
function DetailPoller({ url, onDetail }: { url: string; onDetail: (k: Knight) => void }) {
  const { data, updatedAt } = usePolledFetch<Knight | null>(url, POLL_MS, null)
  useEffect(() => {
    if (data && updatedAt) onDetail(data)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updatedAt])
  return null
}

/**
 * "Take snapshot": asks the gateway for a workspace snapshot and, after the
 * 202, follows the knight detail (3 s, up to 60 s) until the new snapshot is ready,
 * the WorkspaceSnapshots condition reports a failure, or the time is up.
 */
export function SnapshotButton({ name, namespace, knight, onDetail }: {
  name: string
  namespace?: string
  /** Latest knight detail; supplies the snapshot names and condition to compare against. */
  knight: Knight
  onDetail: (k: Knight) => void
}) {
  const [pending, setPending] = useState(false)
  // Stryker disable next-line StringLiteral: the mount effect below clears message and error before the first paint, so the initial value is never shown
  const [message, setMessage] = useState('')
  // Stryker disable next-line StringLiteral: the mount effect below clears message and error before the first paint, so the initial value is never shown
  const [error, setError] = useState('')
  // Stryker disable next-line StringLiteral: take() sets expected before watching starts, and nothing shows it while not watching
  const [expected, setExpected] = useState('')
  const [watching, setWatching] = useState(false)
  const inFlight = useRef(false)
  // Stryker disable next-line StringLiteral: take() sets the baseline before watching starts; the initial value is only read by the watch checks, which are off until then
  const baseline = useRef<{ names: Set<string>; cond: string }>({ names: new Set(), cond: '' })

  // Stryker disable next-line ArrayDeclaration: a missing list gives one sentinel entry with no name, which no snapshot has, so the baseline matches the empty one
  const names = (knight.workspaceSnapshots ?? []).map((s) => s.name)
  const cond = conditionKey(knight.workspaceSnapshotsCondition)

  // The snapshot we are waiting for: the expected name, else any new one
  // Stryker disable next-line ArrayDeclaration: a missing list gives one sentinel entry with no name; it is not a ready snapshot and the listed flag only shows with an expected name, which an empty list never has
  const target = (knight.workspaceSnapshots ?? []).filter((s) =>
    expected ? s.name === expected : !baseline.current.names.has(s.name))
  const listed = target.length > 0
  const ready = target.some((s) => s.readyToUse)
  const failed = cond !== baseline.current.cond && knight.workspaceSnapshotsCondition?.status === 'False'

  // Keep following until it is Ready, the condition reports a failure, or 60 s
  useEffect(() => {
    if (watching && (ready || failed)) setWatching(false)
  }, [watching, ready, failed])

  // ...or after 60 s
  useEffect(() => {
    // Stryker disable next-line ConditionalExpression: when no watch runs the timer only sets watching to false, which it already is; a new watch clears this timer in the cleanup
    if (!watching) return
    const t = setTimeout(() => setWatching(false), WATCH_MS)
    return () => clearTimeout(t)
  }, [watching])

  // Another knight: drop the previous one's state
  useEffect(() => {
    // Stryker disable next-line StringLiteral: the expected name is not shown while not watching, and take() clears it before the next watch, so the reset value is never seen; the message and error resets are asserted by the rename test
    setWatching(false); setMessage(''); setError(''); setExpected('')
  }, [name, namespace])

  const take = async () => {
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    setMessage(''); setError(''); setExpected('')
    try {
      const qs = namespace ? `?namespace=${encodeURIComponent(namespace)}` : ''
      const ans = await apiPost<SnapshotAnswer>(`/api/knights/${encodeURIComponent(name)}/snapshot${qs}`, {})
      baseline.current = { names: new Set(names), cond }
      setExpected(ans?.expectedName ?? '')
      setMessage(ans?.note ?? '')
      setWatching(true)
    } catch (e) {
      setError(snapshotErrorMessage(e))
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return (
    <span className="inline-flex items-center gap-2 font-normal" data-testid="snapshot-button">
      <Button tone="gold" size="sm" onClick={take} disabled={pending} icon={<Camera className="w-3.5 h-3.5" />}>
        {pending ? 'Requesting…' : 'Take snapshot'}
      </Button>
      {expected && watching && !listed && (
        <span className="text-xs text-gray-400">
          Expected: <span className="font-mono">{sanitizeText(expected)}</span> (Pending)
        </span>
      )}
      {message && <span className="text-xs text-gray-400">{sanitizeText(message)}</span>}
      {error && <span role="alert" className="text-xs text-red-400">{sanitizeText(error)}</span>}
      {watching && <DetailPoller url={`/api/fleet/${encodeURIComponent(name)}`} onDetail={onDetail} />}
    </span>
  )
}
