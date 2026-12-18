import { Camera } from 'lucide-react'
import type { Knight } from '../../hooks/useFleet'
import { formatAge } from '../../lib/format'
import { sanitizeText } from '../../lib/untrusted'
import { SnapshotButton } from '../SnapshotButton'
import { CopyButton } from '../ui'

function SnapshotCopyButton({ name }: { name: string }) {
  return (
    <CopyButton
      text={name}
      iconOnly
      iconClassName="w-3 h-3"
      resetMs={1500}
      ariaLabel={`Copy snapshot name ${name}`}
      className="text-gray-400 hover:text-roundtable-gold"
    />
  )
}

/** `now` (ms) fixes the clock for snapshot ages; defaults to the current time. */
export function SnapshotsSection({ knight, knightDetail, onDetail, now }: { knight: Knight; knightDetail: Knight; onDetail: (d: Knight) => void; now?: number }) {
  return (
    <div>
      <h3 className="text-sm font-medium text-gray-400 mb-3 flex flex-wrap items-center gap-x-2 gap-y-1">
        <Camera className="w-4 h-4" />
        Workspace snapshots ({knightDetail.workspaceSnapshots?.length ?? 0})
        {knightDetail.workspaceSnapshotsCondition && (
          <span
            // Stryker disable next-line StringLiteral, ConditionalExpression, EqualityOperator: amber vs gray and the wrapping classes are colour and layout only; the status, reason and message text are asserted
            className={`min-w-0 break-words text-xs font-normal ${knightDetail.workspaceSnapshotsCondition.status === 'False' ? 'text-amber-400' : 'text-gray-400'}`}
          >
            WorkspaceSnapshots: {sanitizeText(knightDetail.workspaceSnapshotsCondition.status)}
            {knightDetail.workspaceSnapshotsCondition.reason ? ` (${sanitizeText(knightDetail.workspaceSnapshotsCondition.reason)})` : ''}
          </span>
        )}
        <span className="ml-auto">
          <SnapshotButton name={knight.name} namespace={knight.namespace} knight={knightDetail} onDetail={onDetail} />
        </span>
      </h3>
      {knightDetail.workspaceSnapshotsCondition?.message && (
        <p className={`text-xs mb-2 ${knightDetail.workspaceSnapshotsCondition.status === 'False' ? 'text-amber-300' : 'text-gray-400'} break-words`}>{sanitizeText(knightDetail.workspaceSnapshotsCondition.message)}</p>
      )}
      {(knightDetail.workspaceSnapshots?.length ?? 0) === 0 ? (
        <p className="text-xs text-gray-400 bg-roundtable-slate border border-roundtable-steel/50 rounded-lg px-3 py-2">No snapshots yet</p>
      ) : (<>
      <ul className="bg-roundtable-slate border border-roundtable-steel/50 rounded-lg divide-y divide-roundtable-steel/30">
        {knightDetail.workspaceSnapshots!.map((snap) => (
          <li key={snap.name} className="px-3 py-2 flex items-center gap-2 text-xs">
            <span className="font-mono text-gray-200 truncate min-w-0">{sanitizeText(snap.name)}</span>
            <SnapshotCopyButton name={snap.name} />
            <span className="ml-auto text-gray-400">{formatAge(snap.createdAt, '—', now)}</span>
            <span
              // Stryker disable next-line StringLiteral: badge padding and colour classes only; the Ready and Pending text is asserted
              className={`px-2 py-0.5 rounded-full border ${snap.readyToUse ? 'text-green-400 bg-green-500/10 border-green-500/20' : 'text-yellow-400 bg-yellow-500/10 border-yellow-500/20'}`}
            >
              {snap.readyToUse ? 'Ready' : 'Pending'}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-gray-400 mt-2">
        Fork from one with <code className="font-mono">spec.workspace.fromSnapshot</code>
      </p>
      </>)}
    </div>
  )
}
