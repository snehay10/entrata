import type { AiResponse } from "../schemas.js";
import type { Highlight, PartKind, StructureItem } from "../types.js";

/** Kinds the JS parser always detects. If the AI names one the parser didn't find, it's invented. */
const AST_TRACKED: ReadonlySet<PartKind> = new Set([
  "function",
  "class",
  "method",
  "loop",
  "condition",
  "error-handling",
]);

export interface CheckResult {
  highlights: Highlight[];
  dropped: number;
  problems: string[];
}

const sameKind = (a: PartKind, b: PartKind) =>
  a === b || (a === "function" && b === "method") || (a === "method" && b === "function");

const overlaps = (a: { startLine: number; endLine: number }, b: { startLine: number; endLine: number }) =>
  a.startLine <= b.endLine && b.startLine <= a.endLine;

/**
 * Checks every highlight the AI returned against the real code.
 * - Line numbers must exist in the code.
 * - With an AST (JavaScript): the part must match something the parser found;
 *   matched parts get the parser's exact line numbers and verified = true.
 * - Without an AST (Python): a named part must actually appear on those lines.
 * Anything that fails is dropped, so the user never sees an invented part.
 */
export function checkHighlights(
  aiHighlights: AiResponse["highlights"],
  code: string,
  structure: StructureItem[] | null
): CheckResult {
  const lines = code.split("\n");
  const lineCount = lines.length;
  const textOf = (start: number, end: number) => lines.slice(start - 1, end).join("\n");

  const kept: Highlight[] = [];
  const problems: string[] = [];

  for (const h of aiHighlights) {
    const label = `${h.kind} "${h.name}" (lines ${h.startLine}-${h.endLine})`;

    // 1. Line numbers must be inside the code
    if (h.startLine < 1 || h.endLine > lineCount || h.startLine > h.endLine) {
      problems.push(`${label} has line numbers outside the code (it has ${lineCount} lines).`);
      continue;
    }

    // 2. JavaScript: match against the parser's facts
    if (structure) {
      const match = structure.find(
        (s) =>
          sameKind(s.kind, h.kind) &&
          overlaps(s, h) &&
          (!h.name || !s.name || s.name === h.name || s.name.endsWith(`.${h.name}`) || s.kind === "loop" || s.kind === "condition")
      );
      if (match) {
        kept.push({ ...h, startLine: match.startLine, endLine: match.endLine, verified: true });
        continue;
      }
      if (AST_TRACKED.has(h.kind)) {
        problems.push(`${label} does not exist in the code according to the parser.`);
        continue;
      }
    }

    // 3. No AST match possible: a named part must appear on its lines
    if (h.name && !textOf(h.startLine, h.endLine).includes(h.name)) {
      problems.push(`${label}: the name "${h.name}" does not appear on those lines.`);
      continue;
    }

    kept.push({ ...h, verified: false });
  }

  // Remove duplicates (same kind and same lines)
  const seen = new Set<string>();
  const unique = kept.filter((h) => {
    const key = `${h.kind}:${h.startLine}:${h.endLine}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return { highlights: unique, dropped: aiHighlights.length - kept.length, problems };
}
