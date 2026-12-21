import { z } from "zod";
import { PART_KINDS } from "./types.js";

export const MAX_CODE_CHARS = 10_000;
export const MAX_CODE_LINES = 300;

/** Validates the request body of POST /api/explain. */
export const explainRequestSchema = z.object({
  language: z.enum(["javascript", "python"]),
  code: z
    .string()
    .trim()
    .min(1, "Code is empty")
    .max(MAX_CODE_CHARS, `Code is too long (max ${MAX_CODE_CHARS} characters)`)
    .refine((c) => c.split("\n").length <= MAX_CODE_LINES, {
      message: `Code is too long (max ${MAX_CODE_LINES} lines)`,
    }),
});

/** Validates the JSON the AI returns. Anything that doesn't match is rejected. */
export const aiResponseSchema = z.object({
  explanation: z.string().min(1),
  highlights: z.array(
    z.object({
      kind: z.enum(PART_KINDS),
      name: z.string(),
      startLine: z.number().int(),
      endLine: z.number().int(),
      note: z.string().min(1),
    })
  ),
  issues: z.array(
    z.object({
      severity: z.enum(["error", "warning"]),
      line: z.number().int(),
      message: z.string().min(1),
    })
  ),
  complexity: z.object({
    time: z.string(),
    space: z.string(),
    reason: z.string(),
    determinable: z.boolean(),
  }),
  functionComplexities: z.array(
    z.object({
      name: z.string(),
      startLine: z.number().int(),
      endLine: z.number().int(),
      time: z.string(),
      space: z.string(),
      reason: z.string(),
      determinable: z.boolean(),
    })
  ),
  optimized: z.object({
    code: z.string(),
    changes: z.string(),
    isImproved: z.boolean(),
  }),
});

export type AiResponse = z.infer<typeof aiResponseSchema>;

/**
 * The same shape as plain JSON Schema, sent to Gemini so it is forced to
 * answer in this format. Written by hand to stay within what Gemini accepts.
 */
export const aiResponseJsonSchema = {
  type: "object",
  properties: {
    explanation: {
      type: "string",
      description: "Plain-English explanation of what the code does, 2 to 4 sentences.",
    },
    highlights: {
      type: "array",
      description: "Key parts of the code. Use the line numbers from the provided structure when available.",
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: [...PART_KINDS] },
          name: { type: "string", description: "Identifier name as written in the code, or empty string." },
          startLine: { type: "integer" },
          endLine: { type: "integer" },
          note: { type: "string", description: "One short sentence on what this part does." },
        },
        required: ["kind", "name", "startLine", "endLine", "note"],
      },
    },
    issues: {
      type: "array",
      description: "Real bugs that would cause an error or wrong result when the code runs. Empty array if none. No style comments.",
      items: {
        type: "object",
        properties: {
          severity: { type: "string", enum: ["error", "warning"], description: "error = will crash or throw; warning = likely wrong result" },
          line: { type: "integer" },
          message: { type: "string", description: "One short sentence describing the problem." },
        },
        required: ["severity", "line", "message"],
      },
    },
    functionComplexities: {
      type: "array",
      description: "One entry per named function or method defined in the code, in order. Empty array if there are none.",
      items: {
        type: "object",
        properties: {
          name: { type: "string", description: "Function name exactly as written in the code." },
          startLine: { type: "integer" },
          endLine: { type: "integer" },
          time: { type: "string", description: "Big-O time of one call, e.g. O(n), or 'Not determinable'." },
          space: { type: "string", description: "Big-O extra space of one call (include the recursion stack), or 'Not determinable'." },
          reason: { type: "string", description: "One short sentence explaining the estimate." },
          determinable: { type: "boolean" },
        },
        required: ["name", "startLine", "endLine", "time", "space", "reason", "determinable"],
      },
    },
    complexity: {
      type: "object",
      description: "Overall complexity of the whole snippet: its most expensive part.",
      properties: {
        time: { type: "string", description: "Big-O time, e.g. O(n), or 'Not determinable'." },
        space: { type: "string", description: "Big-O extra space, e.g. O(1), or 'Not determinable'." },
        reason: { type: "string", description: "One sentence explaining the estimate." },
        determinable: { type: "boolean" },
      },
      required: ["time", "space", "reason", "determinable"],
    },
    optimized: {
      type: "object",
      properties: {
        code: { type: "string", description: "Improved version of the full code, or an empty string if there is no meaningful improvement." },
        changes: { type: "string", description: "What changed and why, in 1-2 sentences. Say 'No meaningful optimization' if unchanged." },
        isImproved: { type: "boolean" },
      },
      required: ["code", "changes", "isImproved"],
    },
  },
  required: ["explanation", "highlights", "issues", "functionComplexities", "complexity", "optimized"],
} as const;
