import { Router } from "express";
import { explainRequestSchema } from "../schemas.js";
import { explainCode } from "../services/explainService.js";
import { CodeSyntaxError } from "../parsers/jsParser.js";
import { checkLanguage } from "../parsers/languageCheck.js";
import { LlmError } from "../llm/gemini.js";

export const explainRouter = Router();

/**
 * POST /api/explain
 * Body: { language: "javascript" | "python", code: string }
 * The code is only parsed and sent to the AI. It is never executed.
 */
explainRouter.post("/explain", async (req, res) => {
  const parsed = explainRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    return;
  }

  const { code, language } = parsed.data;

  try {
    const result = await explainCode(code, language);
    res.json(result);
  } catch (err) {
    if (err instanceof CodeSyntaxError) {
      // A syntax error is often just the wrong language selected: say so
      const languageWarning = checkLanguage(code, language);
      res.status(422).json({
        error: `Syntax error${err.line ? ` on line ${err.line}` : ""}: ${err.message}`,
        line: err.line,
        languageWarning,
      });
      return;
    }
    if (err instanceof LlmError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error("Unexpected error in /api/explain:", err);
    res.status(500).json({ error: "Something went wrong on the server." });
  }
});
