import { useState, useEffect, useRef, useCallback, createContext, useContext, type ReactNode } from 'react'
import { apiGet } from '../lib/api'

export interface NatsEvent {
  type: 'task' | 'result' | 'chain'
  subject: string
  /** RoundTable the event belongs to (#239); absent from older APIs */
  table?: string
  data: unknown
  timestamp: string
  /** True when the event arrived over the live WebSocket (vs seeded from history) */
  live?: boolean
}

/**
 * Message types delivered to topic listeners instead of the event feed.
 * `chain` carries live Chain state (ChainSummary + envelope `op`), not
 * feed events, so it is routed here too.
 */
export type WsTopic = 'running' | 'activity' | 'chain' | 'cards'
const TOPICS: ReadonlySet<string> = new Set<WsTopic>(['running', 'activity', 'chain', 'cards'])
/** Receives the message's `data`, plus the whole envelope (e.g. for `op`). */
export type TopicListener = (data: unknown, msg: Record<string, unknown>) => void

const MAX_EVENTS = 200
const RECONNECT_DELAY_MS = 3000
const MAX_RECONNECT_DELAY_MS = 30000

/** Add jitter (±25%) to prevent thundering herd reconnects (#37) */
function jitter(ms: number): number {
  return ms * (0.75 + Math.random() * 0.5)
}

/** Generate a dedup key from an event's subject + timestamp */
export function eventKey(e: NatsEvent): string {
  return `${e.subject}:${e.timestamp}`
}

/**
 * Owns a WebSocket connection + event feed. Use via WebSocketProvider /
 * useWebSocket — mounting this hook directly opens a NEW connection
 * (4 NATS subscriptions server-side) and refetches history.
 */
function useWebSocketConnection() {
  const [events, setEvents] = useState<NatsEvent[]>([])
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const reconnectDelay = useRef(RECONNECT_DELAY_MS)
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Stryker disable next-line BooleanLiteral: the mount effect sets it to true before anything reads it
  const mountedRef = useRef(true)
  const hasConnected = useRef(false)
  const seenEvents = useRef(new Set<string>())
  const topicListeners = useRef(new Map<string, Set<TopicListener>>())

  /**
   * Seed the feed from /api/tasks (JetStream history). Runs on mount and after
   * every reconnect so results published while the socket was down appear;
   * events merge through the existing key dedup, once each (#630).
   */
  const loadHistory = useCallback(() => {
    type HistoryResult = { type?: string; subject?: string; table?: string; data?: unknown; timestamp?: string }
    apiGet<{ results?: HistoryResult[] }>('/api/tasks')
      .then((data) => {
        // Stryker disable next-line ConditionalExpression: after unmount the state setters below are no-ops, so the guard has no visible effect
        if (!mountedRef.current) return
        setHistoryError(null)
        const historical: NatsEvent[] = (data.results || [])
          .map((r: HistoryResult) => ({
            type: (r.type || 'result') as NatsEvent['type'],
            subject: r.subject || '',
            ...(r.table ? { table: r.table } : {}),
            data: r.data,
            timestamp: r.timestamp || new Date().toISOString(),
          }))
          .reverse() // newest first
          .slice(0, MAX_EVENTS)
        // Stryker disable next-line ConditionalExpression,EqualityOperator: merging an empty history changes nothing
        if (historical.length > 0) {
          // Track historical event keys for dedup
          for (const h of historical) {
            seenEvents.current.add(eventKey(h))
          }
          setEvents((prev) => {
            // Merge: live events take priority, dedup against history
            const existingKeys = new Set(prev.map(eventKey))
            const newHistory = historical.filter((h: NatsEvent) => !existingKeys.has(eventKey(h)))
            const merged = [...prev, ...newHistory]
            // A backfill after a reconnect holds events newer than some
            // already shown; keep the feed newest first.
            merged.sort((x, y) => (Date.parse(y.timestamp) || 0) - (Date.parse(x.timestamp) || 0))
            return merged.slice(0, MAX_EVENTS)
          })
        }
      })
      .catch((e: unknown) => {
        // The WS still works; surface the failure so an empty feed isn't read as idle.
        // Stryker disable next-line ConditionalExpression: setting state after unmount is dropped
        if (mountedRef.current) setHistoryError(e instanceof Error ? e.message : 'request failed')
      })
  // Stryker disable next-line ArrayDeclaration: dependency list of a callback that never changes identity
  }, [])

  const connect = useCallback(() => {
    // Stryker disable next-line ConditionalExpression: connect is only called from the mounted effect or a timer cleared on unmount; the guard is defensive
    if (!mountedRef.current) return

    // Clean up existing connection
    if (wsRef.current) {
      wsRef.current.onclose = null
      wsRef.current.close()
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const ws = new WebSocket(`${protocol}//${window.location.host}/api/ws`)

    ws.onopen = () => {
      if (!mountedRef.current) return
      setConnected(true)
      setError(null)
      reconnectDelay.current = RECONNECT_DELAY_MS // Reset backoff on success
      // Backfill what was published while the socket was down (#630).
      if (hasConnected.current) loadHistory()
      hasConnected.current = true
    }

    ws.onerror = () => {
      // Stryker disable next-line BooleanLiteral,ConditionalExpression: after unmount setError is a no-op, so the guard has no visible effect
      if (!mountedRef.current) return
      setError('WebSocket connection error')
    }

    ws.onclose = (e) => {
      if (!mountedRef.current) return
      setConnected(false)
      // Surface the close reason for diagnosis. The API returns a 503 on the
      // upgrade when its NATS connection is down (browsers report that as a
      // reasonless code-1006 close), and a clean shutdown sends 1011 with a
      // reason — either way, don't silently show a bare "Disconnected".
      const reason = e.reason || (e.code === 1006 ? 'live feed unreachable (backend may be starting or NATS is down)' : `closed (code ${e.code})`)
      setError(reason)

      // Exponential backoff reconnect with jitter (#37)
      const delay = jitter(reconnectDelay.current)
      reconnectDelay.current = Math.min(reconnectDelay.current * 2, MAX_RECONNECT_DELAY_MS)
      reconnectTimer.current = setTimeout(connect, delay)
    }

    ws.onmessage = (e) => {
      if (!mountedRef.current) return
      try {
        const msg = JSON.parse(e.data)
        // Topic messages (e.g. running-task deltas) are state updates, not
        // feed events: route them to their listeners only.
        // Stryker disable next-line ConditionalExpression,LogicalOperator: a null or non-string type throws or misses TOPICS either way; the catch below swallows it
        if (msg && typeof msg.type === 'string' && TOPICS.has(msg.type)) {
          // Stryker disable next-line OptionalChaining: a missing listener set throws and the catch below swallows it, same outcome
          topicListeners.current.get(msg.type)?.forEach((fn) => fn(msg.data, msg))
          return
        }
        const event: NatsEvent = { ...msg, live: true }
        const key = eventKey(event)
        if (seenEvents.current.has(key)) return // deduplicate
        seenEvents.current.add(key)
        // Prevent unbounded growth of seen set
        if (seenEvents.current.size > MAX_EVENTS * 2) {
          const entries = Array.from(seenEvents.current)
          seenEvents.current = new Set(entries.slice(entries.length - MAX_EVENTS))
        }
        setEvents((prev) => {
          const next = [event, ...prev]
          // Stryker disable next-line ConditionalExpression,EqualityOperator: slicing a list that is not longer than the cap returns the same items
          return next.length > MAX_EVENTS ? next.slice(0, MAX_EVENTS) : next
        })
      } catch {
        // ignore parse errors
      }
    }

    wsRef.current = ws
  // Stryker disable next-line ArrayDeclaration: loadHistory never changes identity, so the effect deps are equivalent
  }, [loadHistory])

  // Seed with recent history from JetStream on mount
  useEffect(() => {
    mountedRef.current = true
    loadHistory()

    connect()
    return () => {
      mountedRef.current = false
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current)
      if (wsRef.current) {
        wsRef.current.onclose = null
        wsRef.current.close()
      }
    }
  // Stryker disable next-line ArrayDeclaration: connect and loadHistory never change identity, so the effect deps are equivalent
  }, [connect, loadHistory])

  const clearEvents = useCallback(() => {
    setEvents([])
    seenEvents.current.clear()
  // Stryker disable next-line ArrayDeclaration: dependency list of a callback that never changes identity
  }, [])

  /** Listen for `{type: topic, data}` messages; returns an unsubscribe fn. */
  const subscribeTopic = useCallback((topic: WsTopic, fn: TopicListener) => {
    let set = topicListeners.current.get(topic)
    if (!set) {
      set = new Set()
      topicListeners.current.set(topic, set)
    }
    set.add(fn)
    return () => { set.delete(fn) }
  // Stryker disable next-line ArrayDeclaration: dependency list of a callback that never changes identity
  }, [])

  /** Send a JSON command (e.g. an activity subscribe); false when not connected. */
  const send = useCallback((msg: unknown): boolean => {
    const ws = wsRef.current
    if (!ws || ws.readyState !== 1 /* OPEN */) return false
    ws.send(JSON.stringify(msg))
    return true
  // Stryker disable next-line ArrayDeclaration: dependency list of a callback that never changes identity
  }, [])

  return { events, connected, error, historyError, clearEvents, subscribeTopic, send }
}

export type WebSocketState = ReturnType<typeof useWebSocketConnection>

/** Exported so stories can supply a fake connection. */
export const WebSocketContext = createContext<WebSocketState | null>(null)

/**
 * Holds the app's single WebSocket connection and event feed (#127).
 * Mount once near the root; every useWebSocket() consumer shares it.
 */
export function WebSocketProvider({ children }: { children: ReactNode }) {
  const ws = useWebSocketConnection()
  return <WebSocketContext.Provider value={ws}>{children}</WebSocketContext.Provider>
}

/** Access the shared WebSocket event feed. Requires WebSocketProvider. */
export function useWebSocket(): WebSocketState {
  const ctx = useContext(WebSocketContext)
  if (!ctx) {
    throw new Error('useWebSocket must be used within a WebSocketProvider')
  }
  return ctx
}
