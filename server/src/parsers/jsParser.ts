import { parse } from "@babel/parser";
import type { FunctionFacts, PartKind, StructureItem } from "../types.js";

/** Thrown when the submitted code is not valid JavaScript. */
export class CodeSyntaxError extends Error {
  constructor(message: string, public line?: number, public column?: number) {
    super(message);
  }
}

// Minimal view of a Babel AST node; we only read these fields.
interface AstNode {
  type: string;
  loc?: { start: { line: number }; end: { line: number } };
  [key: string]: unknown;
}

const isNode = (v: unknown): v is AstNode =>
  typeof v === "object" && v !== null && typeof (v as AstNode).type === "string";

const LOOP_TYPES = new Set([
  "ForStatement",
  "ForInStatement",
  "ForOfStatement",
  "WhileStatement",
  "DoWhileStatement",
]);

const FUNCTION_TYPES = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
  "ClassMethod",
  "ClassPrivateMethod",
  "ObjectMethod",
]);

// Array/string methods that walk through every item: a hidden loop.
const ITERATING_METHODS = new Set([
  "map", "forEach", "filter", "reduce", "reduceRight", "some", "every", "find", "findIndex",
  "findLast", "findLastIndex", "includes", "indexOf", "lastIndexOf", "flatMap", "sort", "toSorted",
]);

/** Gets a readable name for an identifier-like node (e.g. `foo`, `obj.bar`). */
function nameOf(node: unknown): string {
  if (!isNode(node)) return "";
  if (node.type === "Identifier" || node.type === "PrivateName") {
    const id = node.type === "PrivateName" ? (node.id as AstNode) : node;
    return String((id as { name?: string }).name ?? "");
  }
  if (node.type === "StringLiteral") return String(node.value ?? "");
  if (node.type === "MemberExpression") {
    return `${nameOf(node.object)}.${nameOf(node.property)}`;
  }
  return "";
}

/**
 * Result of analysing JavaScript: key parts + variables used but never defined.
 */
export interface JsAnalysis {
  structure: StructureItem[];
  undefinedVariables: { name: string; line: number }[];
  /** Named functions and methods, with complexity hints */
  functions: FunctionFacts[];
}

/**
 * Measures one function's body: the deepest loop nesting and how often it calls
 * itself. Inline callbacks (arr.map(x => ...)) count as part of the body, because
 * they run inside it; separately named inner functions are measured on their own.
 */
function measureFunction(fn: AstNode, name: string): Pick<FunctionFacts, "loopNesting" | "recursiveCalls"> {
  const ownName = name.split(".").pop() ?? name;
  let loopNesting = 0;
  let recursiveCalls = 0;

  const visit = (node: AstNode, depth: number, parent: AstNode | null, key: string) => {
    const isInlineCallback = parent?.type === "CallExpression" && key === "arguments";
    if (node !== fn && FUNCTION_TYPES.has(node.type) && !isInlineCallback) return;

    // A loop nests everything inside it
    const childDepth = LOOP_TYPES.has(node.type) ? depth + 1 : depth;
    let ownDepth = childDepth;
    let iterates = false;

    if (node.type === "CallExpression" && isNode(node.callee)) {
      const callee = node.callee;
      // Recursion: `fib(...)` inside fib, or `this.walk(...)` inside the method walk.
      // `this.items.push(x)` inside a method named push is NOT recursion.
      if (callee.type === "Identifier" && String(callee.name) === ownName) recursiveCalls++;
      if (callee.type === "MemberExpression") {
        const method = nameOf(callee.property);
        if (method === ownName && isNode(callee.object) && callee.object.type === "ThisExpression") recursiveCalls++;
        // arr.map(cb) is a hidden loop: only its callback runs once per item.
        // A chain like arr.map(...).sort() runs one after the other, so not nested.
        if (ITERATING_METHODS.has(method)) {
          iterates = true;
          ownDepth = depth + 1;
        }
      }
    }

    loopNesting = Math.max(loopNesting, ownDepth);
    forEachChild(node, (child, childKey) =>
      visit(child, iterates && childKey === "arguments" ? depth + 1 : childDepth, node, childKey)
    );
  };

  visit(fn, 0, null, "");
  return { loopNesting, recursiveCalls };
}

/**
 * Parses JavaScript and returns its key parts (functions, classes, loops,
 * conditions, try/catch) with exact line numbers, plus any variables that
 * are used but never defined.
 * Throws CodeSyntaxError if the code doesn't parse.
 */
export function analyzeJavaScript(code: string): JsAnalysis {
  let ast: unknown;
  try {
    ast = parse(code, {
      sourceType: "unambiguous",
      plugins: ["jsx"],
    });
  } catch (err) {
    const e = err as { message?: string; loc?: { line: number; column: number } };
    throw new CodeSyntaxError(
      (e.message ?? "Invalid JavaScript").replace(/\s*\(\d+:\d+\)$/, ""),
      e.loc?.line,
      e.loc?.column
    );
  }

  const items: StructureItem[] = [];
  const functions: FunctionFacts[] = [];

  const add = (kind: PartKind, name: string, node: AstNode) => {
    if (!node.loc) return;
    items.push({ kind, name, startLine: node.loc.start.line, endLine: node.loc.end.line });
  };

  // Named functions and methods get their own complexity entry
  const addFunction = (name: string, node: AstNode) => {
    if (!name || !node.loc) return;
    functions.push({ name, startLine: node.loc.start.line, endLine: node.loc.end.line, ...measureFunction(node, name) });
  };

  // Walk every node in the tree. `parent` helps name anonymous functions
  // such as `const add = () => {}`.
  const walk = (node: AstNode, parent?: AstNode) => {
    switch (node.type) {
      case "FunctionDeclaration":
        add("function", nameOf(node.id), node);
        addFunction(nameOf(node.id), node);
        break;
      case "FunctionExpression":
      case "ArrowFunctionExpression": {
        let name = nameOf(node.id);
        if (!name && parent?.type === "VariableDeclarator") name = nameOf(parent.id);
        if (!name && parent?.type === "AssignmentExpression") name = nameOf(parent.left);
        if (!name && parent?.type === "ObjectProperty") name = nameOf(parent.key);
        // Skip tiny inline callbacks like arr.map(x => x * 2) unless they span lines
        const multiLine = node.loc && node.loc.end.line > node.loc.start.line;
        if (name || multiLine) add("function", name || "anonymous function", node);
        // Callbacks passed to a call are measured as part of the function around them
        if (parent?.type !== "CallExpression") addFunction(name, node);
        break;
      }
      case "ClassDeclaration":
      case "ClassExpression":
        add("class", nameOf(node.id), node);
        break;
      case "ClassMethod":
      case "ClassPrivateMethod":
      case "ObjectMethod":
        add("method", nameOf(node.key), node);
        addFunction(nameOf(node.key), node);
        break;
      case "IfStatement":
        add("condition", "if", node);
        break;
      case "SwitchStatement":
        add("condition", "switch", node);
        break;
      case "TryStatement":
        add("error-handling", "try/catch", node);
        break;
      default:
        if (LOOP_TYPES.has(node.type)) {
          add("loop", node.type.replace("Statement", "").replace(/^./, (c) => c.toLowerCase()), node);
        }
    }

    forEachChild(node, (child) => walk(child, node));
  };

  if (isNode(ast)) walk(ast);

  // `else if` is nested inside the outer if; keep both but sort by position.
  items.sort((a, b) => a.startLine - b.startLine || b.endLine - a.endLine);

  functions.sort((a, b) => a.startLine - b.startLine);

  return {
    structure: items,
    undefinedVariables: isNode(ast) ? findUndefinedVariables(ast) : [],
    functions,
  };
}

// Names that exist without being declared (browser + Node.js globals).
const KNOWN_GLOBALS = new Set([
  "undefined", "NaN", "Infinity", "globalThis", "arguments", "this",
  "console", "window", "document", "navigator", "location", "history", "localStorage", "sessionStorage",
  "alert", "confirm", "prompt", "fetch", "Request", "Response", "Headers", "URL", "URLSearchParams",
  "FormData", "Blob", "File", "FileReader", "AbortController", "Event", "CustomEvent", "EventTarget",
  "HTMLElement", "Element", "Node", "MutationObserver", "IntersectionObserver", "ResizeObserver",
  "requestAnimationFrame", "cancelAnimationFrame", "performance", "crypto", "structuredClone",
  "setTimeout", "clearTimeout", "setInterval", "clearInterval", "setImmediate", "clearImmediate", "queueMicrotask",
  "Object", "Array", "String", "Number", "Boolean", "Symbol", "BigInt", "Function", "Date", "RegExp", "Math", "JSON",
  "Promise", "Map", "Set", "WeakMap", "WeakSet", "WeakRef", "Proxy", "Reflect", "Intl",
  "Error", "TypeError", "RangeError", "SyntaxError", "ReferenceError", "EvalError", "URIError", "AggregateError",
  "ArrayBuffer", "SharedArrayBuffer", "DataView", "Int8Array", "Uint8Array", "Uint8ClampedArray", "Int16Array",
  "Uint16Array", "Int32Array", "Uint32Array", "Float32Array", "Float64Array", "BigInt64Array", "BigUint64Array",
  "TextEncoder", "TextDecoder", "atob", "btoa", "encodeURIComponent", "decodeURIComponent", "encodeURI", "decodeURI",
  "parseInt", "parseFloat", "isNaN", "isFinite", "eval",
  "require", "module", "exports", "process", "Buffer", "__dirname", "__filename", "global",
  "React", "JSX",
]);

/** Adds every name bound by a declaration pattern: `a`, `{ a, b: c }`, `[a, ...rest]`, `a = 1`. */
function collectPatternNames(pattern: unknown, out: Set<string>) {
  if (!isNode(pattern)) return;
  switch (pattern.type) {
    case "Identifier":
      out.add(String(pattern.name));
      break;
    case "ObjectPattern":
      for (const p of (pattern.properties as unknown[]) ?? []) {
        if (isNode(p)) collectPatternNames(p.type === "RestElement" ? p.argument : p.value, out);
      }
      break;
    case "ArrayPattern":
      for (const el of (pattern.elements as unknown[]) ?? []) collectPatternNames(el, out);
      break;
    case "RestElement":
      collectPatternNames(pattern.argument, out);
      break;
    case "AssignmentPattern":
      collectPatternNames(pattern.left, out);
      break;
  }
}

/**
 * Finds identifiers that are read but never declared anywhere in the snippet
 * and are not known globals. Deliberately conservative (ignores scopes): it
 * only reports a name that is declared nowhere, so a report is a real bug.
 */
function findUndefinedVariables(ast: AstNode): { name: string; line: number }[] {
  // Pass 1: every name declared anywhere
  const declared = new Set<string>();
  const collectDeclared = (node: AstNode) => {
    switch (node.type) {
      case "VariableDeclarator":
        collectPatternNames(node.id, declared);
        break;
      case "FunctionDeclaration":
      case "FunctionExpression":
      case "ArrowFunctionExpression":
      case "ObjectMethod":
      case "ClassMethod":
      case "ClassPrivateMethod":
        collectPatternNames(node.id, declared);
        for (const p of (node.params as unknown[]) ?? []) collectPatternNames(p, declared);
        break;
      case "ClassDeclaration":
      case "ClassExpression":
        collectPatternNames(node.id, declared);
        break;
      case "CatchClause":
        collectPatternNames(node.param, declared);
        break;
      case "ImportSpecifier":
      case "ImportDefaultSpecifier":
      case "ImportNamespaceSpecifier":
        collectPatternNames(node.local, declared);
        break;
    }
    forEachChild(node, (child) => collectDeclared(child));
  };
  collectDeclared(ast);

  // Pass 2: every identifier used as a value
  const found = new Map<string, number>();
  const visit = (node: AstNode, parent: AstNode | null, key: string) => {
    if (node.type === "Identifier" && parent && isReference(parent, key)) {
      const name = String(node.name);
      if (!declared.has(name) && !KNOWN_GLOBALS.has(name) && !found.has(name) && node.loc) {
        found.set(name, node.loc.start.line);
      }
    }
    forEachChild(node, (child, childKey) => visit(child, node, childKey));
  };
  visit(ast, null, "");

  return [...found].map(([name, line]) => ({ name, line }));
}

/** False when an Identifier in this position is a name, not a variable read. */
function isReference(parent: AstNode, key: string): boolean {
  switch (parent.type) {
    case "MemberExpression":
    case "OptionalMemberExpression":
      return key !== "property" || Boolean(parent.computed);
    case "ObjectProperty":
    case "ObjectMethod":
    case "ClassMethod":
    case "ClassProperty":
    case "ClassPrivateProperty":
      return key === "value" || (key === "key" && Boolean(parent.computed));
    case "VariableDeclarator":
      return key === "init";
    case "FunctionDeclaration":
    case "FunctionExpression":
    case "ArrowFunctionExpression":
    case "ClassDeclaration":
    case "ClassExpression":
      return key === "body" || key === "superClass";
    case "CatchClause":
    case "LabeledStatement":
    case "BreakStatement":
    case "ContinueStatement":
    case "ImportSpecifier":
    case "ImportDefaultSpecifier":
    case "ImportNamespaceSpecifier":
    case "ExportSpecifier":
    case "MetaProperty":
    case "RestElement":
    case "ArrayPattern":
    case "ObjectPattern":
      return false;
    case "AssignmentPattern":
      return key === "right";
    default:
      return true;
  }
}

/** Calls fn for each child AST node, with the property name it sits under. */
function forEachChild(node: AstNode, fn: (child: AstNode, key: string) => void) {
  for (const [key, value] of Object.entries(node)) {
    if (key === "loc" || key === "leadingComments" || key === "trailingComments") continue;
    if (Array.isArray(value)) {
      for (const child of value) if (isNode(child)) fn(child, key);
    } else if (isNode(value)) {
      fn(value, key);
    }
  }
}
