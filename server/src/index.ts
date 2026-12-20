import "dotenv/config";
import express from "express";
import cors from "cors";
import { explainRouter } from "./routes/explain.js";

const app = express();
const PORT = Number(process.env.PORT) || 5000;

// Allow the React dev server to call this API
app.use(cors());
// Parse JSON bodies; cap size so huge snippets are rejected early
app.use(express.json({ limit: "100kb" }));

// Health check: confirms the server is running and the API key is configured
app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    geminiKeyConfigured:
      Boolean(process.env.GEMINI_API_KEY) &&
      process.env.GEMINI_API_KEY !== "your-gemini-api-key-here",
  });
});

app.use("/api", explainRouter);

// Malformed JSON body or body too large
app.use((err: Error & { status?: number; type?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err.type === "entity.too.large") {
    res.status(413).json({ error: "Code is too large." });
    return;
  }
  if (err.type === "entity.parse.failed") {
    res.status(400).json({ error: "Request body is not valid JSON." });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server." });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
