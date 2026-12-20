import type { ExplainResponse, Language } from './types'

/** Longest the browser waits for an answer (the server's own limit is 45 s). */
const REQUEST_TIMEOUT_MS = 60_000

/** Error from the API, with the code line to mark when it's a syntax error. */
export class ApiError extends Error {
  status: number
  line?: number
  languageWarning?: string | null
  /** true when the user pressed Cancel (not a real error) */
  cancelled: boolean

  constructor(message: string, status: number, line?: number, languageWarning?: string | null, cancelled = false) {
    super(message)
    this.status = status
    this.line = line
    this.languageWarning = languageWarning
    this.cancelled = cancelled
  }
}

/**
 * Calls the backend. The Vite proxy forwards /api to the Express server.
 * `signal` lets the caller cancel; a timeout cancels automatically.
 */
export async function explainCode(code: string, language: Language, signal?: AbortSignal): Promise<ExplainResponse> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout

  let res: Response
  try {
    res = await fetch('/api/explain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, language }),
      signal: combined,
    })
  } catch {
    if (signal?.aborted) throw new ApiError('Request cancelled.', 0, undefined, null, true)
    if (timeout.aborted) throw new ApiError('The request took too long (over 60 seconds). Please try again.', 0)
    throw new ApiError('Cannot reach the server. Is it running on port 5000?', 0)
  }

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new ApiError(data.error ?? `Request failed (${res.status})`, res.status, data.line, data.languageWarning)
  }
  return data as ExplainResponse
}
