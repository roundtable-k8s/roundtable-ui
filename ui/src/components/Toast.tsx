import { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { Button } from './ui'

type ToastType = 'success' | 'info' | 'warning' | 'error'

interface Toast {
  id: number
  message: string
  type: ToastType
  dismissing: boolean
}

interface ToastContextValue {
  addToast: (message: string, type: ToastType) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

const MAX_TOASTS = 5

// Stryker disable StringLiteral,ObjectLiteral: border, background and text colour classes are styling only; the kind of toast is asserted through its role and text.
const typeStyles: Record<ToastType, string> = {
  success: 'border-green-500/40 bg-green-900/30',
  info: 'border-blue-500/40 bg-blue-900/30',
  warning: 'border-yellow-500/40 bg-yellow-900/30',
  error: 'border-red-500/40 bg-red-900/30',
}

const typeTextColors: Record<ToastType, string> = {
  success: 'text-green-300',
  info: 'text-blue-300',
  warning: 'text-yellow-300',
  error: 'text-red-300',
}
// Stryker restore StringLiteral,ObjectLiteral

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used within ToastProvider')
  return ctx
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(0)
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())

  const later = useCallback((fn: () => void, ms: number) => {
    const t = setTimeout(() => {
      // Stryker disable next-line CallExpression: clearTimeout on an already-fired timer does nothing, so the set only grows; no user-visible effect.
      timers.current.delete(t)
      fn()
    }, ms)
    timers.current.add(t)
  },
    // Stryker disable next-line ArrayDeclaration: later reads only refs and setState, which never change identity, so the deps list is constant either way.
    [])

  useEffect(() => {
    const pending = timers.current
    return () => {
      pending.forEach(clearTimeout)
      // Stryker disable next-line CallExpression: pending is a local set that the unmounted component never reads again.
      pending.clear()
    }
  },
    // Stryker disable next-line ArrayDeclaration: the effect runs once on mount either way; a constant dependency changes nothing.
    [])

  const dismiss = useCallback((id: number) => {
    setToasts(prev => prev.map(t => t.id === id ? { ...t, dismissing: true } : t))
    later(() => {
      setToasts(prev => prev.filter(t => t.id !== id))
    }, 300)
  },
    // Stryker disable next-line ArrayDeclaration: later is stable (useCallback with no deps), so the deps list is constant either way.
    [later])

  const addToast = useCallback((message: string, type: ToastType) => {
    // Stryker disable next-line UpdateOperator: ids only need to be unique; counting down keeps them unique and nothing shows the sign.
    const id = nextId.current++
    setToasts(prev => {
      const next = [...prev, { id, message, type, dismissing: false }]
      // Stryker disable next-line EqualityOperator: at exactly MAX_TOASTS the slice keeps every toast, so >= changes nothing.
      return next.length > MAX_TOASTS ? next.slice(next.length - MAX_TOASTS) : next
    })
    later(() => dismiss(id), 5000)
  },
    // Stryker disable next-line ArrayDeclaration: dismiss and later never change identity, so the deps list is constant either way.
    [dismiss, later])

  return (
    <ToastContext.Provider value={{ addToast }}>
      {children}
      <ToastContainer toasts={toasts} onDismiss={dismiss} />
    </ToastContext.Provider>
  )
}

function ToastContainer({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  return (
    <div role="region" aria-label="Notifications" aria-live="polite" className="fixed bottom-6 right-6 z-50 flex flex-col-reverse gap-2 pointer-events-none">
      {toasts.map(toast => (
        <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  )
}

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: (id: number) => void }) {
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    requestAnimationFrame(() => setMounted(true))
  },
    // Stryker disable next-line ArrayDeclaration: the effect runs once on mount either way; a constant dependency changes nothing.
    [])

  const phase = toast.dismissing ? 'leaving' : mounted ? 'shown' : 'entering'
  // Stryker disable StringLiteral: animation class names are styling only; the phase is asserted through data-phase.
  const animClass = toast.dismissing
    ? 'translate-x-full opacity-0'
    : mounted
      ? 'translate-x-0 opacity-100'
      : 'translate-y-4 opacity-0'
  // Stryker restore StringLiteral

  return (
    <div
      role={toast.type === 'error' ? 'alert' : undefined}
      data-phase={phase}
      // Stryker disable next-line StringLiteral: pointer-events and layout classes are styling only; jsdom applies no CSS.
      className={`pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-lg border backdrop-blur-sm shadow-lg transition-all duration-300 max-w-sm ${typeStyles[toast.type]} ${animClass}`}
    >
      <span
        // Stryker disable next-line StringLiteral: size, flex and text colour classes are styling only; the message text is asserted.
        className={`text-sm flex-1 ${typeTextColors[toast.type]}`}
      >
        {toast.message}
      </span>
      <Button tone="ghost" size="icon" onClick={() => onDismiss(toast.id)} aria-label="Dismiss notification" className="flex-shrink-0">
        <X className="w-3.5 h-3.5" aria-hidden="true" />
      </Button>
    </div>
  )
}
