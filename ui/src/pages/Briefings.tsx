import { formatDay, formatNumber } from '../lib/format'
import { useState, useEffect, useMemo, useRef } from 'react'
import { BookOpen, Calendar, FileText, ChevronLeft, ChevronRight, Clock } from 'lucide-react'
import { Spinner, EmptyState, PageHeader, ErrorBanner, Button } from '../components/ui'
import { SafeMarkdown } from '../components/SafeMarkdown'
import { usePolledFetch } from '../hooks/usePolledFetch'

// Helper to calculate reading time (assuming ~200 words per minute)
function calculateReadingTime(text: string): string {
  const words = text.trim().split(/\s+/).length
  const minutes = Math.ceil(words / 200)
  return `${minutes} min read`
}

// Helper to count words
function countWords(text: string): number {
  return text.trim().split(/\s+/).length
}

const LIST_REFRESH_MS = 60_000

interface BriefingEntry {
  name: string
  dir: string
}

interface ContentError {
  /** Only a 404 means "no briefing for this date"; other failures can be retried. */
  notFound: boolean
  message: string
}

const entryKey = (b: BriefingEntry) => `${b.dir}/${b.name}`

// Newest first: the names are dates, so reverse alphabetical order is reverse chronological.
const sortNewestFirst = (entries: BriefingEntry[]) =>
  [...entries].sort((a, b) => a.name.localeCompare(b.name) || a.dir.localeCompare(b.dir)).reverse()

export function BriefingsPage() {
  const list = usePolledFetch<BriefingEntry[] | null>('/api/briefings', LIST_REFRESH_MS, null)
  const briefings = useMemo(() => (list.data ? sortNewestFirst(list.data) : []), [list.data])
  // A failed refresh keeps the list on screen; only a failed first load is shown as an error.
  const loading = list.data === null && list.loading
  const listError = list.data === null ? list.error : null
  const [selected, setSelected] = useState<BriefingEntry | null>(null)
  const prevList = useRef<BriefingEntry[]>([])

  useEffect(() => {
    if (!list.data) return
    // Keep the open briefing on refresh; auto-select the newest only when nothing is selected yet.
    // If the open entry was dropped, fall back to the nearest one (same index, clamped).
    const previous = prevList.current
    prevList.current = briefings
    setSelected((prev) => {
      if (!prev) return briefings[0] ?? null
      const key = entryKey(prev)
      if (briefings.some((b) => entryKey(b) === key)) return prev
      const oldIndex = previous.findIndex((b) => entryKey(b) === key)
      return briefings[Math.min(Math.max(oldIndex, 0), briefings.length - 1)] ?? null
    })
  }, [list.data, briefings])

  // Keyed by value, not object identity: a list refresh must not refetch the open briefing.
  const selectedKey = selected ? entryKey(selected) : ''
  const contentUrl = selected
    ? `/api/briefings/${encodeURIComponent(selected.name.replace('.md', ''))}${selected.dir ? `?dir=${encodeURIComponent(selected.dir)}` : ''}`
    : null
  // Fetched once per briefing; a late answer for a previous selection lands in its own entry.
  const briefing = usePolledFetch<string | null>(contentUrl, 0, null, { text: true })
  const [retrying, setRetrying] = useState(false)
  const content = briefing.data ?? ''
  const contentLoading = contentUrl !== null && briefing.data === null && (briefing.loading || retrying)
  const contentError: ContentError | null =
    briefing.data === null && briefing.error && !retrying
      ? { notFound: briefing.errorStatus === 404, message: briefing.error }
      : null
  const { refresh: refreshContent } = briefing
  const retry = () => {
    setRetrying(true)
    void refreshContent().finally(() => setRetrying(false))
  }

  // The list is newest first, so "older" is the next index and "newer" the previous one.
  const selectedIndex = selected ? briefings.findIndex((b) => entryKey(b) === selectedKey) : -1
  const older = selectedIndex >= 0 ? briefings[selectedIndex + 1] : undefined
  const newer = selectedIndex > 0 ? briefings[selectedIndex - 1] : undefined

  const selectedDate = selected ? selected.name.replace('.md', '') : ''
  const wordCount = content ? countWords(content) : 0
  const readingTime = content ? calculateReadingTime(content) : ''

  return (
    <div>
      <PageHeader icon={BookOpen} title="Chronicles" />

      <div className="flex flex-col md:flex-row gap-6">
        {/* Archive sidebar */}
        <div className="w-full md:w-64 md:shrink-0">
          <div className="bg-roundtable-slate border border-roundtable-steel rounded-xl p-4">
            <h2 className="text-sm font-medium text-gray-400 mb-3">Archives</h2>
            {loading && <p className="text-gray-500 text-sm">Loading...</p>}
            {!loading && !listError && briefings.length === 0 && (
              <p className="text-gray-500 text-xs">No briefings yet</p>
            )}
            <div className="space-y-1 max-h-[70vh] overflow-y-auto">
              {briefings.map((b) => (
                // eslint-disable-next-line no-restricted-syntax -- a selectable list row
                <button
                  key={entryKey(b)}
                  onClick={() => setSelected(b)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${
                    selected && entryKey(selected) === entryKey(b)
                      ? 'bg-roundtable-gold/10 text-roundtable-gold'
                      : 'text-gray-400 hover:text-white hover:bg-roundtable-steel/50'
                  }`}
                >
                  <span>📜 {b.name.replace('.md', '')}</span>
                  <span className="block text-xs text-gray-500 truncate" title={b.dir}>{b.dir}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Briefing content */}
        <div className="flex-1">
          {/* Empty state when no briefings exist */}
          {listError ? (
            <ErrorBanner>Failed to load briefings: {listError}</ErrorBanner>
          ) : !loading && briefings.length === 0 ? (
            <EmptyState
              icon={BookOpen}
              title="No briefings yet"
              sub="Configure a morning chain to generate daily briefings."
            />
          ) : !selected ? (
            <EmptyState
              icon={BookOpen}
              title="Select a chronicle from the archive"
              sub={`${briefings.length} briefings available`}
            />
          ) : (
            <div>
              {/* Date navigation */}
              <div className="flex items-center gap-3 mb-4">
                <Button
                  tone="ghost"
                  size="icon"
                  onClick={() => older && setSelected(older)}
                  disabled={!older}
                  title="Older briefing"
                >
                  <ChevronLeft className="w-5 h-5" />
                </Button>
                
                <div className="flex items-center gap-3 flex-1">
                  <Calendar className="w-5 h-5 text-roundtable-gold" />
                  <h2 className="text-lg font-semibold text-white">
                    {formatDay(selectedDate, 'long')}
                  </h2>
                </div>
                
                <Button
                  tone="ghost"
                  size="icon"
                  onClick={() => newer && setSelected(newer)}
                  disabled={!newer}
                  title="Newer briefing"
                >
                  <ChevronRight className="w-5 h-5" />
                </Button>
              </div>

              {/* Metadata bar */}
              {!contentLoading && !contentError && content && (
                <div className="flex items-center gap-4 mb-4 text-xs text-gray-500">
                  <span className="flex items-center gap-1">
                    <FileText className="w-3 h-3" />
                    {formatNumber(wordCount)} words
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {readingTime}
                  </span>
                  {selected?.dir && <span title="Source directory">📁 {selected.dir}</span>}
                </div>
              )}

              {/* Content area */}
              <div className="bg-roundtable-slate border border-roundtable-steel rounded-xl p-6 min-h-[400px]">
                {contentLoading ? (
                  <div className="flex items-center justify-center py-20">
                    <Spinner />
                  </div>
                ) : contentError?.notFound ? (
                  <EmptyState
                    icon={FileText}
                    title="No briefing available for this date"
                    sub="Try selecting another briefing from the archive"
                  />
                ) : contentError ? (
                  <div className="space-y-4">
                    <ErrorBanner>Failed to load briefing: {contentError.message}</ErrorBanner>
                    <Button onClick={retry}>
                      Retry
                    </Button>
                  </div>
                ) : (
                  <div className="prose prose-invert prose-sm max-w-none 
                    prose-headings:text-white prose-headings:font-semibold
                    prose-h1:text-2xl prose-h2:text-xl prose-h3:text-lg
                    prose-p:text-gray-300 prose-p:leading-relaxed
                    prose-a:text-roundtable-gold prose-a:no-underline hover:prose-a:underline
                    prose-strong:text-white prose-strong:font-semibold
                    prose-code:text-roundtable-gold prose-code:bg-roundtable-steel/50 prose-code:px-1.5 prose-code:py-0.5 prose-code:rounded prose-code:before:content-none prose-code:after:content-none
                    prose-pre:bg-roundtable-steel/30 prose-pre:border prose-pre:border-roundtable-steel
                    prose-ul:text-gray-300 prose-ol:text-gray-300
                    prose-li:text-gray-300 prose-li:marker:text-roundtable-gold
                    prose-blockquote:border-l-roundtable-gold prose-blockquote:text-gray-400
                    prose-hr:border-roundtable-steel">
                    <SafeMarkdown>{content}</SafeMarkdown>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
