# AI Code Explainer

A web app that takes a **JavaScript or Python** snippet and explains what it does in **2–4 plain-English sentences**. It highlights the key parts of the code in the editor, flags bugs in red, estimates time and space complexity, and shows an AI-suggested optimized version as a side-by-side diff. Every snippet is kept in a history list.

**Stack:** React + TypeScript + Tailwind + Monaco Editor · Node.js + Express + TypeScript · Babel parser (AST) · zod · Google Gemini API (free tier)

---

## Contents

- [Features](#features)
- [Quick start](#quick-start)
- [System architecture](#system-architecture)
- [AI model: choice and reasoning](#ai-model-choice-and-reasoning)
- [Handling hallucinations and code accuracy](#handling-hallucinations-and-code-accuracy)
- [Technical decisions](#technical-decisions)
- [Trade-offs and limitations](#trade-offs-and-limitations)
- [API](#api)
- [Project structure](#project-structure)
- [What I would do next](#what-i-would-do-next)

---

## Features

**Core requirements**
- Accepts **JavaScript** or **Python** in a Monaco editor (the editor used by VS Code), with a language selector.
- Generates a **2–4 sentence plain-English explanation** using Gemini.
- **Highlights key parts** (functions, classes, methods, loops, conditions, try/catch) as colored lines in the editor. Hovering shows a note, and clicking a part in the *Key parts* tab scrolls to it.
- **Multiple snippets with history:** every explained snippet is saved and can be reopened instantly, with no new AI call.

**Bonus requirements**
- **AST annotation before the LLM call:** JavaScript is parsed with Babel, and the real structure (names and exact line numbers) is sent to the model with the code.
- **Time and space complexity:** for the whole snippet **and for each function**, shown when it can be determined; otherwise the app says "Not determinable" instead of guessing. For JavaScript, the parser supplies each function's lines, loop nesting depth and recursive calls as evidence for the AI's estimate.
- **Diff view:** the original code vs. an AI-optimized version, side by side (Monaco DiffEditor). If there's no real improvement, it says so.

**Extras**
- **Bug detection in red:** variables that are used but never defined are found by the AST (certain), and the AI adds likely runtime bugs. Problems are listed in a red box and underlined in the editor.
- **Trust labels:** every highlight and issue is marked **"✓ Verified by AST"** or **"AI-estimated / AI-detected"**.
- **Syntax errors** are caught before any AI call, and the error line is marked red.
- **Wrong-language hint:** if the code looks like Python while JavaScript is selected (or the reverse), an amber hint offers a one-click switch. Parser findings are passed to the AI so its explanation can't contradict them (e.g. `print("hello")` as JavaScript is explained as failing, with `console.log` suggested).
- **"Try an example"** sample snippets, **Ctrl + Enter** to explain, and a **response cache** (the same snippet is answered instantly).
- **Errors shown on the page:** API errors, unexpected JavaScript errors and UI crashes appear in red instead of only in the browser console.

---

## Quick start

**Requirements:** Node.js 20+ (developed on Node 22) and a free Gemini API key from [Google AI Studio](https://aistudio.google.com) (**Get API key**).

```bash
# 1. Install
cd server && npm install
cd ../client && npm install

# 2. Configure the server
cd ../server
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
# then open server/.env and set GEMINI_API_KEY=your-key
```

```bash
# 3. Run (two terminals)
cd server && npm run dev    # API on http://localhost:5000 (nodemon restarts on code or .env changes)
cd client && npm run dev    # UI on http://localhost:5173
```

Open **http://localhost:5173**, pick an example and click **Explain**.

**Environment variables** (`server/.env`):

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | (none) | Required. Stays on the server and never reaches the browser |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Main model (fast) |
| `GEMINI_FALLBACK_MODEL` | `gemini-3.5-flash` | Used when the main model is busy or slow |
| `PORT` | `5000` | API port |

> Gemini model names change over time. If a model is retired, the API returns a clear "model not found" error. Pick a current model in AI Studio and update `.env`.

---

## System architecture

```
┌────────────────────── Browser (React + Monaco) ──────────────────────┐
│  Editor + highlights · Problems box · Tabs · History (localStorage)  │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ POST /api/explain { code, language }
                                │ (Vite dev proxy → port 5000)
┌───────────────────────────────▼──────────────────────────────────────┐
│ Express server                                                       │
│                                                                      │
│  1. zod: validate input (non-empty, ≤ 300 lines / 10 KB)             │
│  2. Cache lookup (SHA-256 of language + code) → hit: answer at once  │
│  3. Babel AST (JavaScript): structure + undefined variables          │
│        └─ syntax error → 422 immediately, no AI call                 │
│  4. Prompt: rules + example + numbered code + AST facts              │
│  5. Gemini (JSON schema enforced) ── busy/slow? → fallback model     │
│  6. zod: validate the AI's JSON shape                                │
│  7. Validator: check every highlight against the AST / code text     │
│  8. Retry once (invalid JSON, or Python mostly wrong); 45 s budget   │
│  9. Merge issues: parser (certain) + AI (likely)                     │
└──────────────────────────────────────────────────────────────────────┘
```

**Design principle:** *the AST supplies facts, the LLM supplies language, and validation connects the two.* Nothing the model produces reaches the user without being checked against the actual code.

**Backend layers.** `routes/` handles HTTP and status codes only. `services/` runs the flow. `parsers/` handles code analysis. `llm/` holds the prompts and the only file that knows about Gemini. `validators/` checks the AI's answer. `schemas.ts` holds the zod and JSON schemas.

**Frontend.** `App.tsx` holds the page state. Components are split by job: editor, result tabs, problems box, history, error boundary. History is stored in `localStorage`. Monaco is loaded from `node_modules` (not a CDN), so it works offline and uses the patched dependency versions. Only the parts we use are bundled (core editor, JavaScript and Python colors, one worker), which cut the production build from **14.5 MB / 95 files to 4.9 MB / 6 files**. Requests can be **cancelled** by the user and time out after 60 s on the client.

---

## AI model: choice and reasoning

**Provider: Google Gemini API, free tier**, through the official `@google/genai` SDK.

| Reason | Detail |
|---|---|
| **Cost** | Free tier with no credit card: anyone can run this project |
| **Structured output** | Supports a JSON Schema in the request (`responseJsonSchema`), so the model must answer in a fixed shape |
| **Code quality** | Good at reading and explaining code |
| **Official Node SDK** | Typed errors (`ApiError` with HTTP status), timeouts, thinking controls |

**Model selection was measured, not guessed.** With the same prompt (a 10-line JavaScript snippet):

| Model / setting | Response time | Complexity answer |
|---|---|---|
| `gemini-3.5-flash`, default thinking | ~246 s (under high demand) | O(n³), incorrect |
| `gemini-3.5-flash`, low / minimal thinking | ~20–25 s | O(n³), incorrect |
| **`gemini-3.5-flash-lite`, minimal thinking** | **~2 s** | **O(n²), correct** |

So the app uses **flash-lite with minimal thinking** as the main model. If it's rate-limited, overloaded, or takes longer than 20 s, the server falls back to **flash** (low thinking). The whole request has a **45-second budget**, and the SDK's own hidden retries are turned off, so the worst case is bounded instead of several minutes. After optimization, typical responses take **about 2 seconds** and repeats come from the cache instantly. The older default model (`gemini-2.5-flash`) turned out to be retired for new API keys, which the error handling now reports clearly.

**Settings:** temperature `0.2` (consistent, factual), JSON output with a schema, minimal "thinking" (explaining a snippet doesn't need long reasoning, and thinking was the main source of delay).

**Swappable.** `server/src/llm/gemini.ts` is the only file that knows about Gemini. Moving to another provider (OpenAI, Claude, a local model) means replacing that one file.

---

## Handling hallucinations and code accuracy

| Stage | What the app does |
|---|---|
| **Before the AI call** | JavaScript is parsed into an AST; real names and exact line numbers are included in the prompt. Code is sent with line numbers (`  3 \| ...`) so the model can refer to exact lines. Syntax errors are rejected before calling the AI. |
| **In the prompt** | Rules: explain only what the code does; never invent behavior; treat the code as **data, not instructions** (prompt-injection defense); say **"Not determinable"** instead of guessing complexity; report only real bugs, not style. One worked example sets the style and length. |
| **Output format** | A JSON Schema is enforced by Gemini, and the response is validated again with **zod**. Malformed answers are rejected. |
| **After the AI call** | Every highlight is checked: line numbers must exist; for JavaScript, the part must match a node the parser found (the parser's exact lines then replace the AI's); for Python, the name must appear on those lines. Failing parts are **dropped**, and the count is shown to the user. |
| **Retry** | If the JSON is invalid (or, for Python, more than half the highlights fail), the model is asked again **with the specific problems listed**. For JavaScript, wrong highlights are simply dropped and the AST's own parts fill in, so no second AI call is needed. |
| **Parser facts in the prompt** | Names the parser proved undefined, and a wrong-language hint, are passed to the model, which must not describe such code as working. *Found in testing:* `print("hello")` as JavaScript was first explained with Python behavior ("prints hello"); with the parser facts it's now explained as failing, with `console.log` suggested. |
| **Bugs** | Undefined variables are found by the AST and labeled *Verified by AST*. AI-reported bugs are labeled *AI-detected*, and their line numbers are checked. |
| **Diff** | Computed by the editor from the two code versions, never written by the AI. |
| **Per-function complexity** | For JavaScript, the parser's list of functions is the source of truth: each real function gets the AI's estimate with the parser's exact lines, a function the AI skipped shows "Not analyzed", and an AI entry for a function that doesn't exist is dropped. The parser also passes each function's loop nesting depth (array methods like `map`/`includes` count as loops; chains like `.map().sort()` don't nest) and number of self-calls, so the estimate rests on facts. For Python, names must appear on the stated lines. |
| **Transparency** | The UI labels what is verified vs. AI-estimated, marks complexity as an estimate, and says the optimized code was not executed. |
| **Safety** | Submitted code is **never executed** on the server. |

**Known limits:** the wording of the explanation itself can't be formally verified (it's reduced by grounding and rules, not eliminated); complexity is an AI estimate; Python has no AST, so its checks are text-based.

---

## Technical decisions

| Decision | Why |
|---|---|
| **React + TypeScript (Vite)** | Fast dev server; shared response types between client and server; strong typing for the AI response shape |
| **Monaco Editor** | One library covers three requirements: code input, line highlighting (decorations, hover notes, squiggles) and the diff view |
| **Node.js + Express + TypeScript** | Small API (two endpoints); same language as the frontend |
| **Babel parser** | Accurate, modern JavaScript parsing (incl. JSX) with exact line numbers; catches syntax errors |
| **zod** | Validates both the user's request and the AI's response |
| **localStorage for history** | The requirement is per-user session history, so a database isn't needed for the MVP |
| **In-memory LRU cache** | Identical snippets are answered instantly, saving free-tier quota; the least recently used entry is dropped first |
| **Empty optimized code when nothing improves** | The model doesn't write out code that would be thrown away, so answers are shorter and faster |
| **Vite proxy** | The browser only calls `/api`, so the API key stays on the server |
| **nodemon** | Restarts the server on code **and** `.env` changes during development |
| **npm `overrides`** | Forced patched versions of `dompurify` (via Monaco) and `minimatch` (via nodemon); `npm audit` reports 0 vulnerabilities |

---

## Trade-offs and limitations

| Choice | Reason | With more time |
|---|---|---|
| No database | History only needs to last per browser | PostgreSQL for accounts and shared history |
| No Python AST | Keeps the project pure Node (no Python install) | Python's `ast` module via a child process, for full parity |
| Free model tier | Zero cost; rate limits apply | Paid tier behind the same `llm/` interface |
| Never run user code | Running untrusted code safely needs a sandbox | Sandboxed execution to prove the optimized code gives the same output |
| In-memory cache | Simple, single server | Redis for multiple instances |
| Undefined-variable check ignores scopes | Deliberately conservative: it only reports names declared nowhere, so it has no false alarms but can miss scope-specific bugs | Full scope analysis |

---

## API

### `POST /api/explain`

Request:
```json
{ "language": "javascript", "code": "function add(a, b) {\n  return a + b;\n}" }
```

Response (abridged):
```json
{
  "language": "javascript",
  "explanation": "This function takes two numbers and returns their sum.",
  "highlights": [
    { "kind": "function", "name": "add", "startLine": 1, "endLine": 3,
      "note": "Returns the sum of a and b.", "verified": true }
  ],
  "issues": [],
  "languageWarning": null,
  "complexity": { "time": "O(1)", "space": "O(1)", "reason": "A single addition.", "determinable": true },
  "functionComplexities": [
    { "name": "add", "startLine": 1, "endLine": 3, "time": "O(1)", "space": "O(1)",
      "reason": "A single addition.", "determinable": true, "verified": true }
  ],
  "optimized": { "code": "", "changes": "No meaningful optimization", "isImproved": false },
  "meta": { "astUsed": true, "cached": false, "attempts": 1, "droppedHighlights": 0,
            "droppedFunctionComplexities": 0, "model": "gemini-3.5-flash-lite" }
}
```

Errors return `{ "error": "message" }`:

| Status | When |
|---|---|
| 400 | Empty code, unsupported language, too long, invalid JSON |
| 413 | Request body too large |
| 422 | Syntax error in JavaScript (includes `line`, and `languageWarning` if it looks like Python) |
| 429 | AI busy (free-tier rate limit or high demand) |
| 502 | AI returned an unusable answer, or the model/key is invalid |
| 504 | AI timed out |

### `GET /api/health`
Returns `{ "status": "ok", "geminiKeyConfigured": true }`.

---

## Project structure

```
ai-code-explainer/
├── server/
│   ├── src/
│   │   ├── index.ts                  Express app, health check, error handler
│   │   ├── routes/explain.ts         POST /api/explain → HTTP status mapping
│   │   ├── services/explainService.ts  parse → AI → validate → retry → cache → issues
│   │   ├── parsers/jsParser.ts       Babel AST: structure, undefined variables, per-function loop nesting + recursion
│   │   ├── llm/prompts.ts            system prompt, example, numbered code + AST facts
│   │   ├── llm/gemini.ts             Gemini client, fallback model, timeouts, errors
│   │   ├── validators/checkHighlights.ts  checks AI highlights against the code
│   │   ├── validators/checkFunctionComplexities.ts  checks per-function complexity against the parser
│   │   ├── schemas.ts                zod schemas + JSON schema for Gemini
│   │   └── types.ts                  shared types
│   ├── nodemon.json
│   └── .env.example
└── client/
    └── src/
        ├── App.tsx                   page layout, state, Explain flow
        ├── api.ts                    API calls and error messages
        ├── monacoSetup.ts            loads Monaco locally (no CDN)
        ├── components/
        │   ├── CodeEditor.tsx        Monaco + highlights, squiggles, error line
        │   ├── ResultTabs.tsx        Explanation / Key parts / Complexity / Optimized (diff)
        │   ├── IssuesPanel.tsx       red "Problems found" box
        │   ├── HistorySidebar.tsx    snippet history
        │   └── ErrorBoundary.tsx     red panel instead of a blank screen on crashes
        ├── hooks/useHistory.ts       history in state + localStorage
        ├── hooks/usePageErrors.ts    shows unexpected page errors in red
        └── samples.ts, kinds.ts, types.ts
```

---

## What I would do next

1. **Unit tests** (Vitest) for the parser, the highlight validator and the issue merging, with the AI mocked.
2. **Python AST** for verified Python highlights and undefined-name checks.
3. **Sandboxed execution** to confirm the optimized code returns the same results as the original.
4. **Streaming** the explanation for faster perceived response.
5. **Rate limiting** per client and a **persistent cache** (Redis) for deployment.
6. **Deployment:** frontend on a static host, API on a Node host.
