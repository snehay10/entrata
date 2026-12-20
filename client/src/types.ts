// Same shapes the server returns from POST /api/explain.

export type Language = 'javascript' | 'python'

export type PartKind =
  | 'function'
  | 'class'
  | 'method'
  | 'loop'
  | 'condition'
  | 'error-handling'
  | 'return'
  | 'variable'
  | 'other'

export interface Highlight {
  kind: PartKind
  name: string
  startLine: number
  endLine: number
  note: string
  /** true = line numbers confirmed by the AST parser; false = AI-estimated */
  verified: boolean
}

/** A likely bug in the code. "parser" = certain (AST); "ai" = reported by the AI. */
export interface CodeIssue {
  severity: 'error' | 'warning'
  line: number
  message: string
  source: 'parser' | 'ai'
}

export interface ExplainResponse {
  language: Language
  explanation: string
  highlights: Highlight[]
  /** Missing in results saved before this feature existed */
  issues?: CodeIssue[]
  /** Set when the code looks like a different language than the one selected */
  languageWarning?: string | null
  complexity: { time: string; space: string; reason: string; determinable: boolean }
  optimized: { code: string; changes: string; isImproved: boolean }
  meta: {
    astUsed: boolean
    cached: boolean
    attempts: number
    droppedHighlights: number
    model: string
  }
}

/** One saved snippet in the history sidebar. */
export interface Snippet {
  id: string
  title: string
  language: Language
  code: string
  result: ExplainResponse
  createdAt: number
}
