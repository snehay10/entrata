import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Snippet } from '../types'

const STORAGE_KEY = 'code-explainer-history-v1'
const MAX_ITEMS = 30

function load(): Snippet[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return [] // storage blocked or corrupted: start empty
  }
}

/** Snippet history kept in React state and mirrored to localStorage. */
export function useHistory() {
  const [items, setItems] = useState<Snippet[]>(load)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
    } catch {
      // Storage full or blocked: history still works for this session
    }
  }, [items])

  // Stable functions (useCallback) and a stable object (useMemo), so components
  // and effects that depend on them don't re-run on every render.
  const add = useCallback(
    (snippet: Snippet) =>
      setItems((prev) => [snippet, ...prev.filter((s) => s.id !== snippet.id)].slice(0, MAX_ITEMS)),
    []
  )
  const remove = useCallback((id: string) => setItems((prev) => prev.filter((s) => s.id !== id)), [])
  const clear = useCallback(() => setItems([]), [])

  return useMemo(() => ({ items, add, remove, clear }), [items, add, remove, clear])
}
