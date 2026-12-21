# AI Code Explainer

Paste **JavaScript or Python** code and get a **2–4 sentence plain-English explanation**. The app highlights the key parts in the editor, flags bugs in red, estimates time and space complexity (overall and per function), and shows an AI-optimized version as a side-by-side diff. Every snippet is kept in a history list.

**Stack:** React + TypeScript + Tailwind + Monaco Editor · Node.js + Express + TypeScript · Babel parser (AST) · zod · Google Gemini API (free tier)

**Core idea:** *the AST supplies facts, the LLM supplies language, and validation connects the two.* Nothing the model says reaches the user without being checked against the real code.

---

## Contents

- [Features](#features)
- [Quick start](#quick-start)
- [Environment variables](#environment-variables)
- [Architecture](#architecture)
- [AI model: choice and reasoning](#ai-model-choice-and-reasoning)
- [Handling hallucinations and code accuracy](#handling-hallucinations-and-code-accuracy)
- [Technical decisions and trade-offs](#technical-decisions-and-trade-offs)
- [API](#api)
- [Project structure](#project-structure)
- [What I would do next](#what-i-would-do-next)

---

## Features

**Required**
- JavaScript or Python input in a Monaco editor (the editor from VS Code), with a language selector.
- A 2–4 sentence plain-English explanation from Gemini.
- Key parts (functions, classes, loops, conditions, try/catch) highlighted in the editor, with hover notes.
- Multiple snippets with history (saved in the browser; reopening one makes no AI call).

**Bonus**
- **AST annotation:** JavaScript is parsed with Babel before the AI call; real names and line numbers go into the prompt.
- **Complexity:** overall and per function, or "Not determinable" instead of a guess.
- **Diff view:** original vs. AI-optimized code, side by side.

**Extras**
- Bugs shown in red, labeled **"✓ Verified by AST"** (certain) or **"AI-detected"** (likely).
- Syntax errors caught before any AI call, with the error line marked.
- Wrong-language hint with a one-click switch (e.g. Python code with JavaScript selected).
- Response cache, Cancel and Clear buttons, sample snippets, Ctrl + Enter to explain.

---

## Quick start

**You need:** Node.js 20+ (built on Node 22) and a free Gemini API key.

```bash
# 1. Install
cd server && npm install
cd ../client && npm install

# 2. Create the server's .env file from the example
cd ../server
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
# open server/.env and paste your key after GEMINI_API_KEY=

# 3. Run (two terminals)
cd server && npm run dev    # API on http://localhost:5000
cd client && npm run dev    # UI  on http://localhost:5173
```

Open **http://localhost:5173**, pick an example and click **Explain**.

---

## Environment variables

All settings live in **`server/.env`**. The client needs none.

```env
# Required. Your Gemini API key (see below). Never commit the real value.
GEMINI_API_KEY=your-gemini-api-key-here

# Main model (fast) and the fallback used when the main one is busy or slow
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_FALLBACK_MODEL=gemini-3.5-flash

# Port of the API server (the client's Vite proxy points to 5000)
PORT=5000
```

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `GEMINI_API_KEY` | **Yes** | none | Authenticates with the Gemini API |
| `GEMINI_MODEL` | No | `gemini-3.5-flash-lite` | Main model |
| `GEMINI_FALLBACK_MODEL` | No | `gemini-3.5-flash` | Used if the main model is rate-limited, overloaded or slower than 20 s |
| `PORT` | No | `5000` | API port. If you change it, update the proxy in `client/vite.config.ts` |

**Getting a key:** go to [Google AI Studio](https://aistudio.google.com), sign in, click **Get API key → Create API key**, and paste it into `server/.env`. The free tier needs no credit card.

**Keeping it safe:**
- `server/.env` is listed in `.gitignore`, so it is never committed. Only `server/.env.example` (with placeholders) is in the repo.
- The key is read only by the server. The browser calls `/api` through the Vite proxy and never sees it.
- `GET /api/health` reports `"geminiKeyConfigured": true` once the key is set.
- Gemini model names change over time. If one is retired, the app shows a clear "model not found" error: pick a current model in AI Studio and update `.env`. nodemon restarts the server automatically when `.env` changes.

---

## Architecture

```
┌────────────────────── Browser (React + Monaco) ──────────────────────┐
│  Editor + highlights · Problems box · Tabs · History (localStorage)  │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ POST /api/explain { code, language }
                                │ (Vite proxy → port 5000; API key stays on the server)
┌───────────────────────────────▼──────────────────────────────────────┐
│ Express server                                                       │
│  1. zod: validate input (non-empty, ≤ 300 lines / 10,000 chars)      │
│  2. Cache lookup (SHA-256 of language + code) → hit: answer at once  │
│  3. Babel AST (JavaScript): structure, functions, undefined names    │
│        └─ syntax error → 422 immediately, no AI call                 │
│  4. Prompt: rules + example + numbered code + parser facts           │
│  5. Gemini (JSON schema enforced) ── busy/slow? → fallback model     │
│  6. zod: validate the AI's JSON                                      │
│  7. Check highlights and per-function complexity against the code   │
│  8. Retry once only if useful; whole request within 45 s             │
│  9. Merge issues: parser (certain) + AI (likely)                     │
└──────────────────────────────────────────────────────────────────────┘
```

**Backend layers:** `routes/` (HTTP and status codes) → `services/` (the flow) → `parsers/` (AST) → `llm/` (prompts; the only file that knows about Gemini) → `validators/` (checks the AI's answer).

**Frontend:** React state in `App.tsx`; components for the editor, result tabs, problems box, history and an error boundary. Monaco is bundled locally with only the parts used, which cut the build from **14.5 MB to 4.9 MB**. Requests can be cancelled and time out after 60 s.

---

## AI model: choice and reasoning

**Google Gemini API (free tier)** through the official `@google/genai` SDK: free with no credit card, JSON-schema output (the model must answer in a fixed shape), good at code, and typed errors and timeouts in the SDK.

**The model was chosen by measuring**, using the same 10-line JavaScript prompt:

| Model / setting | Response time | Complexity answer |
|---|---|---|
| `gemini-3.5-flash`, default thinking | ~246 s (high demand) | O(n³), incorrect |
| `gemini-3.5-flash`, low thinking | ~20–25 s | O(n³), incorrect |
| **`gemini-3.5-flash-lite`, minimal thinking** | **~2 s** | **O(n²), correct** |

So flash-lite is the main model, with flash as the fallback. Settings: temperature `0.2`, JSON schema, minimal thinking, SDK hidden retries turned off. Typical answers take **about 2 seconds**; repeats come from the cache instantly.

**Swappable:** `server/src/llm/gemini.ts` is the only file that knows about Gemini, so another provider means replacing one file.

---

## Handling hallucinations and code accuracy

| Stage | What the app does |
|---|---|
| **Before the AI call** | JavaScript is parsed into an AST. Real names, line numbers, each function's loop nesting and recursion, and undefined names go into the prompt as facts. Code is sent with line numbers. Syntax errors never reach the AI. |
| **Prompt rules** | Explain only what the code does; treat code as **data, not instructions** (prompt-injection defense); use the language's real rules and error names; say "Not determinable" instead of guessing; report real bugs only. One worked example sets style and length. |
| **Output format** | Gemini must follow a JSON schema, and the answer is validated again with **zod**. |
| **After the AI call** | Every highlight is checked: lines must exist; for JavaScript the part must match what the parser found (the parser's lines replace the AI's); for Python the name must appear on those lines. Failures are **dropped**, and the count is shown. |
| **Per-function complexity** | The parser's function list is the source of truth: invented functions are dropped, skipped ones show "Not analyzed". |
| **Retry** | One retry with the exact problems listed, if the JSON is invalid or most Python highlights fail. |
| **Labels** | Each result is marked *Verified by AST* or *AI-estimated / AI-detected*; complexity is marked as an estimate. |
| **Never trusted to the AI** | The diff is computed by the editor; submitted code is **never executed**. |

*Found in testing:* `print("hello")` as JavaScript was first explained as "prints hello" (Python behavior). Passing the parser's "`print` is undefined" fact to the model fixed it: the explanation now says it fails and suggests `console.log`.

**Known limits:** the explanation's wording can't be formally verified (grounding reduces errors, it doesn't remove them); complexity is an AI estimate; Python has no AST, so its checks are text-based.

---

## Technical decisions and trade-offs

| Choice | Why | Trade-off / with more time |
|---|---|---|
| React + TypeScript (Vite) | Fast dev; client and server share the response types | — |
| Monaco Editor | One library for code input, highlights and the diff | Large bundle (trimmed to the parts used) |
| Express + TypeScript | Small API, same language as the frontend | — |
| Babel parser | Accurate JS parsing with exact lines; catches syntax errors | JavaScript only |
| zod | Validates the request **and** the AI's answer | — |
| localStorage history | The requirement is per-session history | A database for accounts and shared history |
| In-memory LRU cache | Instant repeats, saves free-tier quota | Redis for multiple servers |
| No Python AST | Keeps the project pure Node | A Python parser (e.g. tree-sitter) for full parity |
| Free Gemini tier | Zero cost | Rate limits; a paid tier behind the same `llm/` file |
| Never run user code | Running untrusted code needs a sandbox | Sandboxed runs to prove the optimized code matches |
| Conservative undefined-name check | Reports only names declared nowhere, so no false alarms | Full scope analysis |
| npm `overrides` | Forces patched `dompurify` and `minimatch`; `npm audit` shows 0 vulnerabilities | — |

---

## API

**`POST /api/explain`**: request body `{ "language": "javascript" | "python", "code": "..." }`

Response (abridged):
```json
{
  "explanation": "This function takes two numbers and returns their sum.",
  "highlights": [{ "kind": "function", "name": "add", "startLine": 1, "endLine": 3, "note": "...", "verified": true }],
  "issues": [],
  "complexity": { "time": "O(1)", "space": "O(1)", "reason": "...", "determinable": true },
  "functionComplexities": [{ "name": "add", "startLine": 1, "endLine": 3, "time": "O(1)", "space": "O(1)", "verified": true }],
  "optimized": { "code": "", "changes": "No meaningful optimization", "isImproved": false },
  "meta": { "astUsed": true, "cached": false, "model": "gemini-3.5-flash-lite" }
}
```

| Status | When |
|---|---|
| 400 | Empty code, unsupported language, too long, invalid JSON |
| 413 | Request body too large |
| 422 | JavaScript syntax error (includes the `line`) |
| 429 | AI busy (free-tier limit or high demand) |
| 502 | Unusable AI answer, or invalid model/key |
| 504 | AI timed out |

**`GET /api/health`** returns `{ "status": "ok", "geminiKeyConfigured": true }`.

---

## Project structure

```
ai-code-explainer/
├── server/src/
│   ├── routes/explain.ts          HTTP + status codes
│   ├── services/explainService.ts the flow: cache → parse → AI → validate → retry
│   ├── parsers/                   Babel AST + wrong-language check
│   ├── llm/                       prompts + Gemini client (fallback, timeouts)
│   ├── validators/                checks highlights and per-function complexity
│   └── schemas.ts, types.ts       zod / JSON schemas, shared types
└── client/src/
    ├── App.tsx, api.ts            page state, API call (cancel + timeout)
    ├── components/                editor, result tabs, problems, history, error boundary
    └── hooks/                     history (localStorage), page errors
```

---

## What I would do next

1. **Unit tests** (Vitest) for the parser and validators, with the AI mocked.
2. **Python parser** for verified Python highlights and syntax checks.
3. **Sandboxed execution** to prove the optimized code gives the same results.
4. **Streaming** the explanation for a faster feel.
5. **Rate limiting** per user and a persistent cache (Redis).
6. **Deployment:** frontend on a static host, API on a Node host.
