import { createHash } from "node:crypto";
import { analyzeJavaScript } from "../parsers/jsParser.js";
import { checkLanguage } from "../parsers/languageCheck.js";
import { buildUserPrompt } from "../llm/prompts.js";
import { generateJson, getModelName, LlmError } from "../llm/gemini.js";
import { aiResponseSchema, type AiResponse } from "../schemas.js";
import { checkHighlights, type CheckResult } from "../validators/checkHighlights.js";
import { checkFunctionComplexities } from "../validators/checkFunctionComplexities.js";
import type { CodeIssue, ExplainResponse, Highlight, Language, StructureItem } from "../types.js";

const MAX_ATTEMPTS = 2; // first try + at most one retry with feedback
const TOTAL_BUDGET_MS = 45_000; // hard limit for one explain request, all AI calls included
const MIN_RETRY_MS = 8_000; // only retry if at least this much time is left
const CACHE_LIMIT = 200;

// Same code + language → same answer, without calling the AI again.
// A Map keeps insertion order, so re-inserting on use makes it least-recently-used (LRU):
// the first key is always the one unused for the longest time.
const cache = new Map<string, ExplainResponse>();

function cacheGet(key: string): ExplainResponse | undefined {
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit); // mark as most recently used
  }
  return hit;
}

function cacheSet(key: string, value: ExplainResponse) {
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!); // evict least recently used
  cache.set(key, value);
}

const cacheKey = (code: string, language: Language) =>
  createHash("sha256").update(`${language}\n${code}`).digest("hex");

/** Parses the AI's text as JSON and validates its shape. Returns problems instead of throwing. */
function parseAiJson(text: string): { data?: AiResponse; problem?: string } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { problem: "The answer was not valid JSON." };
  }
  const result = aiResponseSchema.safeParse(json);
  if (!result.success) {
    const first = result.error.issues[0];
    return { problem: `The answer did not match the required format (${first?.path.join(".")}: ${first?.message}).` };
  }
  return { data: result.data };
}

/** Exact wording for common names from other languages; a generic message otherwise. */
function undefinedMessage(name: string): string {
  switch (name) {
    case "print":
      return `"print" is not defined in this code. In Node.js this throws a ReferenceError; in a browser, print() opens the print dialog instead of showing text. Did you mean console.log()?`;
    case "len":
      return `"len" is not a JavaScript function, so this throws a ReferenceError. Use value.length instead.`;
    case "input":
      return `"input" is not a JavaScript function, so this throws a ReferenceError. In a browser, prompt() asks the user for text.`;
    default:
      return `"${name}" is used but never defined, so running this line throws a ReferenceError.`;
  }
}

/**
 * Combines problems found by the parser (certain) with those reported by the AI
 * (likely). AI issues with impossible line numbers are dropped, and an AI issue
 * that repeats a parser finding on the same line is skipped.
 */
function mergeIssues(
  code: string,
  undefinedVariables: { name: string; line: number }[],
  aiIssues: AiResponse["issues"]
): CodeIssue[] {
  const lineCount = code.split("\n").length;

  const parserIssues: CodeIssue[] = undefinedVariables.map((v) => ({
    severity: "error",
    line: v.line,
    message: undefinedMessage(v.name),
    source: "parser",
  }));

  const fromAi: CodeIssue[] = aiIssues
    .filter((i) => i.line >= 1 && i.line <= lineCount)
    .filter((i) => !undefinedVariables.some((v) => v.line === i.line && i.message.includes(v.name)))
    .map((i) => ({ ...i, source: "ai" as const }));

  return [...parserIssues, ...fromAi].sort((a, b) => a.line - b.line);
}

/**
 * When every AI highlight failed validation for JavaScript, show the parser's
 * own parts instead of an empty list. They're facts, so they're marked verified.
 */
function highlightsFromAst(structure: StructureItem[]): Highlight[] {
  return structure.slice(0, 8).map((s) => ({
    ...s,
    note: `${s.kind === "error-handling" ? "Error handling" : s.kind[0].toUpperCase() + s.kind.slice(1)}${s.name ? ` "${s.name}"` : ""} on lines ${s.startLine}–${s.endLine}.`,
    verified: true,
  }));
}

/**
 * The main flow:
 * 1. Parse JavaScript into an AST (throws CodeSyntaxError on bad code, before any AI call)
 * 2. Ask the AI, giving it the code with line numbers + parser facts
 * 3. Validate the JSON shape, then check every highlight against the real code
 * 4. Retry once only when it helps: invalid JSON, or (Python only) mostly wrong
 *    highlights. For JavaScript, wrong highlights are dropped and the AST fills in.
 * Everything runs inside one overall deadline.
 */
export async function explainCode(code: string, language: Language): Promise<ExplainResponse> {
  const key = cacheKey(code, language);
  const hit = cacheGet(key);
  if (hit) return { ...hit, meta: { ...hit.meta, cached: true } };

  const deadline = Date.now() + TOTAL_BUDGET_MS;
  const languageWarning = checkLanguage(code, language);
  const analysis = language === "javascript" ? analyzeJavaScript(code) : null;
  const structure: StructureItem[] | null = analysis ? analysis.structure : null;
  const undefinedNames = analysis ? analysis.undefinedVariables.map((v) => v.name) : [];

  let feedback: string | undefined;
  let best: { data: AiResponse; check: CheckResult } | null = null;
  let attempts = 0;
  let modelUsed = getModelName();
  let mainFailed = false;

  while (attempts < MAX_ATTEMPTS) {
    if (attempts > 0 && deadline - Date.now() < MIN_RETRY_MS) break; // no time left for a useful retry
    attempts++;

    const prompt = buildUserPrompt({
      code,
      language,
      structure,
      functions: analysis ? analysis.functions : null,
      undefinedNames,
      languageWarning,
      feedback,
    });
    // If the main model already timed out in this request, go straight to the fallback
    const reply = await generateJson(prompt, { deadline, skipMain: mainFailed });
    modelUsed = reply.model;
    mainFailed ||= reply.mainFailed;

    const { data, problem } = parseAiJson(reply.text);
    if (!data) {
      feedback = problem; // nothing usable: worth one retry
      continue;
    }

    const check = checkHighlights(data.highlights, code, structure);
    if (!best || check.dropped < best.check.dropped) best = { data, check };

    // JavaScript: bad highlights are already removed and the AST can fill in, so no retry.
    // Python: no AST, so retry once if most highlights were wrong.
    const mostlyWrong = data.highlights.length > 0 && check.dropped * 2 >= data.highlights.length;
    if (language === "javascript" || !mostlyWrong) break;

    feedback = check.problems.slice(0, 5).join(" ");
  }

  if (!best) {
    throw new LlmError("The AI did not return a usable answer. Please try again.", 502);
  }

  const { data, check } = best;
  const highlights =
    check.highlights.length === 0 && structure && structure.length > 0 ? highlightsFromAst(structure) : check.highlights;

  // Per-function complexity, checked against the parser's function list (or the code text)
  const perFunction = checkFunctionComplexities(data.functionComplexities, code, analysis ? analysis.functions : null);

  // An "improvement" must actually differ from the original
  const isImproved =
    data.optimized.isImproved && data.optimized.code.trim() !== "" && data.optimized.code.trim() !== code.trim();

  const result: ExplainResponse = {
    language,
    explanation: data.explanation.trim(),
    highlights,
    issues: mergeIssues(code, analysis?.undefinedVariables ?? [], data.issues),
    languageWarning,
    complexity: data.complexity,
    functionComplexities: perFunction.items,
    optimized: {
      code: isImproved ? data.optimized.code : "",
      changes: isImproved ? data.optimized.changes : "No meaningful optimization",
      isImproved,
    },
    meta: {
      astUsed: structure !== null,
      cached: false,
      attempts,
      droppedHighlights: check.dropped,
      droppedFunctionComplexities: perFunction.dropped,
      model: modelUsed,
    },
  };

  cacheSet(key, result);
  return result;
}
