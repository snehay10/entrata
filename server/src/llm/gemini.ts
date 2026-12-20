import { ApiError, GoogleGenAI, ThinkingLevel } from "@google/genai";
import { aiResponseJsonSchema } from "../schemas.js";
import { SYSTEM_PROMPT } from "./prompts.js";

/** Errors the route turns into friendly HTTP responses. */
export class LlmError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// Measured: flash-lite answers in ~2 s; flash with default thinking took minutes
// under load. So: fast model first with a short timeout, then the fallback,
// all inside the caller's overall deadline.
const MAIN_TIMEOUT_MS = 20_000;
const MIN_USEFUL_MS = 5_000; // don't start a call with less time than this
const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_FALLBACK_MODEL = "gemini-3.5-flash";

let client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "your-gemini-api-key-here") {
    throw new LlmError("Gemini API key is not configured on the server.", 500);
  }
  client ??= new GoogleGenAI({ apiKey });
  return client;
}

export function getModelName(): string {
  return process.env.GEMINI_MODEL || DEFAULT_MODEL;
}

function getFallbackModelName(): string {
  return process.env.GEMINI_FALLBACK_MODEL || DEFAULT_FALLBACK_MODEL;
}

/** One call to one model. Returns the raw JSON text. */
async function callModel(
  model: string,
  userPrompt: string,
  timeoutMs: number,
  thinkingLevel: ThinkingLevel
): Promise<string> {
  const response = await getClient().models.generateContent({
    model,
    contents: userPrompt,
    config: {
      systemInstruction: SYSTEM_PROMPT,
      temperature: 0.2, // low = consistent, factual answers
      responseMimeType: "application/json",
      responseJsonSchema: aiResponseJsonSchema,
      // Explaining a snippet needs little "thinking"; more thinking = much slower
      thinkingConfig: { thinkingLevel },
      // attempts: 1 turns off the SDK's own hidden retries (up to 5, with long
      // waits); we decide about retries and fallbacks ourselves, within a deadline.
      httpOptions: { timeout: timeoutMs, retryOptions: { attempts: 1 } },
    },
  });
  const text = response.text;
  if (!text) throw new LlmError("The AI returned an empty answer.", 502);
  return text;
}

const isTimeout = (err: unknown) =>
  !(err instanceof ApiError) && /timeout|timed out|abort/i.test(err instanceof Error ? err.message : String(err));

/** 429 = rate limit, 503 = overloaded, or too slow: worth trying the fallback model. */
const isBusy = (err: unknown) =>
  (err instanceof ApiError && (err.status === 429 || err.status === 503)) || isTimeout(err);

export interface GenerateOptions {
  /** Time (Date.now() value) by which everything must be finished */
  deadline: number;
  /** Skip the main model, e.g. because it already timed out in this request */
  skipMain?: boolean;
}

/**
 * Sends one prompt to Gemini and returns the raw JSON text and the model used.
 * Tries the main model, then the fallback if the main one is busy or slow,
 * never running past the deadline.
 * This is the only file that knows about Gemini: switching providers
 * means replacing this file, nothing else.
 */
export async function generateJson(
  userPrompt: string,
  { deadline, skipMain = false }: GenerateOptions
): Promise<{ text: string; model: string; mainFailed: boolean }> {
  const main = getModelName();
  const fallback = getFallbackModelName();
  const remaining = () => deadline - Date.now();

  try {
    if (!skipMain || fallback === main) {
      try {
        const text = await callModel(main, userPrompt, Math.min(MAIN_TIMEOUT_MS, remaining()), ThinkingLevel.MINIMAL);
        return { text, model: main, mainFailed: false };
      } catch (err) {
        if (!isBusy(err) || fallback === main || remaining() < MIN_USEFUL_MS) throw err;
        console.warn(`Model ${main} is busy or slow, falling back to ${fallback}`);
      }
    }
    const text = await callModel(fallback, userPrompt, remaining(), ThinkingLevel.LOW);
    return { text, model: fallback, mainFailed: true };
  } catch (err) {
    throw toLlmError(err);
  }
}

/** Turns any SDK/network error into a friendly LlmError with an HTTP status. */
function toLlmError(err: unknown): LlmError {
  if (err instanceof LlmError) return err;
  if (err instanceof ApiError) {
    console.error(`Gemini API error ${err.status}: ${err.message}`);
    if (err.status === 429 || err.status === 503) {
      return new LlmError("The AI is busy right now (free-tier limit or high demand). Please try again in a minute.", 429);
    }
    if (err.status === 404) {
      return new LlmError(`AI model "${getModelName()}" was not found. Check GEMINI_MODEL in server/.env.`, 502);
    }
    if (err.status === 400 || err.status === 401 || err.status === 403) {
      return new LlmError("The AI rejected the request. Check the API key and model in server/.env.", 502);
    }
    return new LlmError("The AI service had a problem. Please try again.", 502);
  }
  const msg = err instanceof Error ? err.message : String(err);
  console.error("AI call failed:", msg);
  if (isTimeout(err)) {
    return new LlmError("The AI took too long to answer. Please try again.", 504);
  }
  return new LlmError("Could not reach the AI service. Please try again.", 502);
}
