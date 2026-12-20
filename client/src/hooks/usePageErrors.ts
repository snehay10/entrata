import { useEffect, useState } from 'react'

export interface PageError {
  id: number
  message: string
}

// Harmless browser/editor noise that is not a real problem for the user
const IGNORED = [
  /ResizeObserver loop/i, // layout notice from the browser
  /^Canceled$/i, // Monaco cancels its own background work
  /Script error\.?$/i, // cross-origin error with no details
]

const toMessage = (value: unknown): string => {
  if (value instanceof Error) return value.message
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

/**
 * Listens for JavaScript errors that happen anywhere on the page
 * (outside React's drawing), so they can be shown in red instead of
 * only in the browser console.
 */
export function usePageErrors() {
  const [errors, setErrors] = useState<PageError[]>([])

  useEffect(() => {
    let nextId = 1
    const push = (raw: unknown) => {
      const message = toMessage(raw)
      if (!message || IGNORED.some((re) => re.test(message))) return
      setErrors((prev) =>
        prev.some((e) => e.message === message) ? prev : [...prev, { id: nextId++, message }].slice(-3)
      )
    }

    const onError = (e: ErrorEvent) => push(e.error ?? e.message)
    const onRejection = (e: PromiseRejectionEvent) => push(e.reason)

    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    return () => {
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
    }
  }, [])

  const dismiss = (id: number) => setErrors((prev) => prev.filter((e) => e.id !== id))

  return { errors, dismiss }
}
