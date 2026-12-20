import type { Language } from "../types.js";

// Strong signs of each language. One strong sign of the *other* language,
// with no sign of the selected one, is enough to warn the user.
const PYTHON_SIGNS: RegExp[] = [
  /^\s*def\s+\w+\s*\(.*\)\s*(->\s*[\w[\], ]+)?\s*:\s*$/m, // def f(x):
  /^\s*(elif|except)\b.*:\s*$/m, // elif ...: / except ...:
  /^\s*(if|for|while|else|try|class|with)\b[^{;]*:\s*$/m, // block ending with ":"
  /^\s*from\s+[\w.]+\s+import\s+\w+/m, // from x import y
  /^\s*import\s+[\w.]+\s*$/m, // import os (no quotes, no "from")
  /(^|[^.\w])print\s*\(/m, // print(...) but not obj.print(
  /\b(True|False|None)\b/, // Python constants
  /\bself\.\w+/, // self.x
];

const JS_SIGNS: RegExp[] = [
  /\b(const|let|var)\s+[\w{[]/, // declarations
  /\bfunction\b/, // function keyword
  /=>/, // arrow functions
  /\bconsole\.\w+\s*\(/, // console.log(...)
  /===|!==/, // strict equality
  /\b(null|undefined)\b/, // JS empty values
  /\)\s*\{\s*$/m, // ") {" block start
  /;\s*$/m, // statement ending with ";"
];

const count = (code: string, signs: RegExp[]) => signs.filter((re) => re.test(code)).length;

/**
 * Returns a warning when the code looks like the other language, e.g.
 * Python code submitted as JavaScript. Heuristic, so it's a hint, not an error.
 */
export function checkLanguage(code: string, selected: Language): string | null {
  const py = count(code, PYTHON_SIGNS);
  const js = count(code, JS_SIGNS);

  if (selected === "javascript" && py > 0 && py > js - 1) {
    return "This code looks like Python, but JavaScript is selected.";
  }
  if (selected === "python" && js > 0 && js > py) {
    return "This code looks like JavaScript, but Python is selected.";
  }
  return null;
}
