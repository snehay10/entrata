import type { AiResponse } from "../schemas.js";
import type { FunctionComplexity, FunctionFacts } from "../types.js";

const MAX_ENTRIES = 20;

export interface FunctionComplexityResult {
  items: FunctionComplexity[];
  /** AI entries removed because no such function exists at those lines */
  dropped: number;
}

const overlaps = (a: { startLine: number; endLine: number }, b: { startLine: number; endLine: number }) =>
  a.startLine <= b.endLine && b.startLine <= a.endLine;

/** "Counter.add" and "add" refer to the same method. */
const sameName = (parserName: string, aiName: string) =>
  parserName === aiName || parserName.split(".").pop() === aiName.split(".").pop();

/**
 * Checks the AI's per-function complexity against the real code.
 * - With parser facts (JavaScript): the parser's function list is the source of truth.
 *   Each real function gets the AI's estimate if the AI named it (with the parser's
 *   exact lines), or "Not analyzed" if the AI skipped it. AI entries for functions
 *   that don't exist are dropped.
 * - Without parser facts (Python): line numbers must exist and the name must appear
 *   on those lines; otherwise the entry is dropped.
 */
export function checkFunctionComplexities(
  aiEntries: AiResponse["functionComplexities"],
  code: string,
  functions: FunctionFacts[] | null
): FunctionComplexityResult {
  const lines = code.split("\n");

  if (functions) {
    const used = new Set<number>();
    const items: FunctionComplexity[] = functions.slice(0, MAX_ENTRIES).map((fn) => {
      // Prefer an entry with the same name and overlapping lines; then the same name anywhere
      let index = aiEntries.findIndex((e, i) => !used.has(i) && sameName(fn.name, e.name) && overlaps(fn, e));
      if (index === -1) index = aiEntries.findIndex((e, i) => !used.has(i) && sameName(fn.name, e.name));

      if (index === -1) {
        return {
          name: fn.name,
          startLine: fn.startLine,
          endLine: fn.endLine,
          time: "Not analyzed",
          space: "Not analyzed",
          reason: "The AI did not return an estimate for this function.",
          determinable: false,
          verified: true,
        };
      }

      used.add(index);
      const e = aiEntries[index];
      return {
        name: fn.name,
        startLine: fn.startLine,
        endLine: fn.endLine,
        time: e.time,
        space: e.space,
        reason: e.reason,
        determinable: e.determinable,
        verified: true,
      };
    });
    return { items, dropped: aiEntries.length - used.size };
  }

  // No parser: check the AI's entries against the code text
  const items: FunctionComplexity[] = [];
  for (const e of aiEntries) {
    const validRange = e.startLine >= 1 && e.endLine <= lines.length && e.startLine <= e.endLine;
    const nameOnLines = e.name !== "" && lines.slice(e.startLine - 1, e.endLine).join("\n").includes(e.name);
    const duplicate = items.some((i) => i.name === e.name && i.startLine === e.startLine);
    if (!validRange || !nameOnLines || duplicate) continue;
    items.push({ ...e, verified: false });
    if (items.length >= MAX_ENTRIES) break;
  }
  return { items, dropped: aiEntries.length - items.length };
}
