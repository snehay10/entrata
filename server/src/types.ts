// Shared types for the explain feature.

export type Language = "javascript" | "python";

/** Kinds of code parts we highlight. */
export const PART_KINDS = [
  "function",
  "class",
  "method",
  "loop",
  "condition",
  "error-handling",
  "return",
  "variable",
  "other",
] as const;
export type PartKind = (typeof PART_KINDS)[number];

/** A code part found by the AST parser (facts, not AI guesses). */
export interface StructureItem {
  kind: PartKind;
  name: string;
  startLine: number;
  endLine: number;
}

/** A highlighted code part returned to the UI. */
export interface Highlight {
  kind: PartKind;
  name: string;
  startLine: number;
  endLine: number;
  note: string;
  /** true = line numbers confirmed by the AST; false = AI-estimated */
  verified: boolean;
}

/** A likely bug in the submitted code (e.g. a variable that is never defined). */
export interface CodeIssue {
  severity: "error" | "warning";
  line: number;
  message: string;
  /** "parser" = found by the AST (certain); "ai" = reported by the AI (likely) */
  source: "parser" | "ai";
}

export interface Complexity {
  time: string;
  space: string;
  reason: string;
  determinable: boolean;
}

/**
 * Facts about one named function, from the parser (JavaScript only).
 * They are hints for the AI's complexity estimate, not a proof of it.
 */
export interface FunctionFacts {
  name: string;
  startLine: number;
  endLine: number;
  /** Deepest nesting of loops, counting array methods like map/includes as loops */
  loopNesting: number;
  /** How many places in the function call the function itself (0 = not recursive) */
  recursiveCalls: number;
}

/** Complexity of one function, returned to the UI. */
export interface FunctionComplexity extends Complexity {
  name: string;
  startLine: number;
  endLine: number;
  /** true = the function and its lines were confirmed by the AST; false = AI-estimated */
  verified: boolean;
}

export interface Optimized {
  code: string;
  changes: string;
  isImproved: boolean;
}

/** What POST /api/explain returns. */
export interface ExplainResponse {
  language: Language;
  explanation: string;
  highlights: Highlight[];
  issues: CodeIssue[];
  /** Set when the code looks like a different language than the one selected */
  languageWarning: string | null;
  /** Overall complexity of the snippet (its most expensive part) */
  complexity: Complexity;
  /** One entry per named function or method */
  functionComplexities: FunctionComplexity[];
  optimized: Optimized;
  meta: {
    astUsed: boolean;
    cached: boolean;
    attempts: number;
    droppedHighlights: number;
    /** AI complexity entries removed because no such function exists */
    droppedFunctionComplexities: number;
    model: string;
  };
}
