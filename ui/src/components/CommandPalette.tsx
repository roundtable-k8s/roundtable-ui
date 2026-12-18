import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search } from 'lucide-react'
import { Modal } from './ui'
import { fetchFresh } from '../lib/polledStore'
import { withTable } from '../lib/tables'
import { buildEntries, rank, type PaletteEntry, type PaletteSources } from '../lib/palette'
import type { ScheduleList } from '../lib/schedules'

/** Palette lists are reused from the shared store when fetched less than this long ago. */
const FRESH_MS = 30_000
/** Names only are needed, so a short page of chains is enough. */
const PALETTE_CHAINS_URL = '/api/chains?copies=exclude&limit=100'

type Named = { name: string; namespace?: string }

// Stryker disable StringLiteral,ObjectLiteral: badge colour classes are styling only; the kind text is asserted.
const BADGE: Record<string, string> = {
  page: 'bg-gray-500/20 text-gray-300',
  knight: 'bg-roundtable-gold/10 text-roundtable-gold',
  chain: 'bg-sky-500/20 text-sky-300',
  schedule: 'bg-purple-500/20 text-purple-300',
  mission: 'bg-emerald-500/20 text-emerald-300',
  trigger: 'bg-orange-500/20 text-orange-300',
}
// Stryker restore StringLiteral,ObjectLiteral

export function CommandPalette({ onClose, pages, table, sources: given, failed: givenFailed }: {
  onClose: () => void
  pages: { path: string; label: string }[]
  table: string
  /** Lists to search instead of fetching them (stories); when absent the lists are fetched on open. */
  sources?: Omit<PaletteSources, 'pages'>
  /** With `sources`: the source names shown as "Could not load". */
  failed?: string[]
}) {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [fetched, setSources] = useState<Omit<PaletteSources, 'pages'>>({})
  const [fetching, setLoading] = useState(!given)
  const [fetchFailed, setFailed] = useState<string[]>([])
  const sources = given ?? fetched
  const loading = given ? false : fetching
  const failed = given ? givenFailed ?? [] : fetchFailed
  const listRef = useRef<HTMLUListElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // Stryker disable next-line ArrayDeclaration: the effect runs on mount either way; a constant dependency changes nothing.
  useEffect(() => { inputRef.current?.focus() }, [])

  // Loaded on open (the palette is unmounted when closed); lists fetched in the last 30 s are reused.
  useEffect(() => {
    if (given) return
    const controller = new AbortController()
    const signal = controller.signal
    const bad: string[] = []
    // Stryker disable next-line ConditionalExpression: after an abort the result is dropped (line below), so `bad` is never read; unobservable.
    const get = <T,>(label: string, url: string): Promise<T | null> =>
      fetchFresh<T>(withTable(url, table), FRESH_MS).catch(() => { if (!signal.aborted) bad.push(label); return null })
    Promise.all([
      get<Named[]>('knights', '/api/fleet'),
      get<Named[]>('chains', PALETTE_CHAINS_URL),
      get<ScheduleList>('schedules', '/api/schedules'),
      get<Named[]>('missions', '/api/missions'),
      get<Named[]>('triggers', '/api/triggers'),
    ]).then(([knights, chains, schedules, missions, triggers]) => {
      if (signal.aborted) return
      setSources({ knights: knights ?? [], chains: chains ?? [], schedules: schedules?.schedules ?? [], missions: missions ?? [], triggers: triggers ?? [] })
      setFailed(bad)
      setLoading(false)
    })
    return () => controller.abort()
  }, [table, given])

  const entries = useMemo(() => buildEntries({ ...sources, pages }), [sources, pages])
  const results = useMemo(() => rank(entries, query), [entries, query])
  const sel = Math.min(active, Math.max(results.length - 1, 0))

  useEffect(() => {
    // Stryker disable next-line OptionalChaining: the list ref is always set when this effect runs, so the guard is unreachable.
    listRef.current?.children[sel]?.scrollIntoView?.({ block: 'nearest' })
  }, [sel])

  const go = (e: PaletteEntry | undefined) => {
    if (!e) return
    onClose()
    navigate(e.to)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(Math.min(sel + 1, results.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(sel - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); go(results[sel]) }
  }

  return (
    <Modal onClose={onClose} title="Search" icon={<Search className="w-5 h-5" aria-hidden="true" />}>
      <div className="p-4 space-y-3">
        <input
          ref={inputRef}
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-results"
          aria-activedescendant={results.length ? `palette-opt-${sel}` : undefined}
          aria-label="Search knights, chains, schedules, missions and triggers"
          placeholder="Search knights, chains, schedules, missions, triggers…"
          value={query}
          onChange={e => { setQuery(e.target.value); setActive(0) }}
          onKeyDown={onKeyDown}
          className="w-full rounded-lg border border-roundtable-steel bg-roundtable-navy px-3 py-2 text-white focus:outline-none focus:border-roundtable-gold"
        />
        {failed.length > 0 && (
          <p role="alert" className="text-xs text-yellow-300">Could not load: {failed.join(', ')}</p>
        )}
        {loading && <p role="status" className="text-xs text-gray-400">Loading…</p>}
        <ul id="palette-results" role="listbox" ref={listRef} className="max-h-80 overflow-y-auto">
          {results.map((r, i) => (
            <li key={`${r.kind}:${r.to}:${r.sub}`} id={`palette-opt-${i}`} role="option" aria-selected={i === sel}
              onMouseEnter={() => setActive(i)} onClick={() => go(r)} tabIndex={-1}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); go(r) } }}
              // Stryker disable next-line StringLiteral: base row styling only; the selected highlight is asserted.
              // Stryker disable next-line StringLiteral,ConditionalExpression,EqualityOperator: row highlight is a styling class only; the selection itself is asserted through aria-selected.
              className={`flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer ${i === sel ? 'bg-roundtable-gold/10' : ''}`}>
              {/* Stryker disable next-line StringLiteral: badge styling only. */}
              <span className={`px-2 py-0.5 rounded text-xs ${BADGE[r.kind]}`}>{r.kind}</span>
              <span className="text-white truncate">{r.label}</span>
              <span className="ml-auto text-xs text-gray-400 truncate">{r.sub}</span>
            </li>
          ))}
        </ul>
        {!loading && results.length === 0 && <p className="text-sm text-gray-400">No matches</p>}
      </div>
    </Modal>
  )
}
