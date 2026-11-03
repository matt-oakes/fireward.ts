import type { Expr, MapEntry, NodeOrError, PathExprPart } from "./ast.js";

/**
 * Print an expression in Fireward's canonical form.
 *
 * This mirrors upstream `ExprPrinter`: spaces around binary operators except
 * `.`, no space after unary operators, `{ "key": value }` maps, `[a, b]` lists,
 * `x[a:b]` ranges, and `$(expr)` path interpolation. Explicit `group` nodes
 * preserve their parentheses; the printer never synthesises new ones.
 *
 * Error holes are only produced by recovery, and generation never runs on an
 * AST with errors, so they print as the empty string.
 */
export function printExpression(expr: Expr): string {
  switch (expr.kind) {
    case "string":
      return expr.raw;
    case "number":
      return formatNumber(expr.value, expr.numberKind);
    case "boolean":
      return expr.value ? "true" : "false";
    case "null":
      return "null";
    case "var":
      return expr.name;
    case "group":
      return `(${printExpression(expr.expr)})`;
    case "unary":
      return `${expr.op}${printExpression(expr.operand)}`;
    case "binary":
      return expr.op === "."
        ? `${printExpression(expr.left)}.${printExpression(expr.right)}`
        : `${printExpression(expr.left)} ${expr.op} ${printExpression(expr.right)}`;
    case "ternary":
      return `${printExpression(expr.cond)} ? ${printExpression(expr.then)} : ${printExpression(expr.else)}`;
    case "call":
      return `${expr.name}(${expr.args.map(printExpression).join(", ")})`;
    case "index":
      return `${printExpression(expr.object)}[${printExpression(expr.index)}${
        expr.rangeEnd === null ? "" : `:${printExpression(expr.rangeEnd)}`
      }]`;
    case "list":
      return `[${expr.elements.map(printExpression).join(", ")}]`;
    case "map":
      return `{ ${expr.entries.map(printMapEntry).join(", ")} }`;
    case "path":
      return `/${expr.parts.map(printPathPart).join("/")}`;
    case "error":
      return "";
  }
}

/** Format a number according to the rewrite's JavaScript-double numeric model. */
export function formatNumber(value: number, kind: "int" | "float"): string {
  return kind === "int" ? String(value) : formatFloat(value);
}

/**
 * Format a float with a deterministic, shortest-round-trip decimal form.
 *
 * The output always contains a decimal point or an exponent. Fixed notation is
 * used for scientific exponents -1 through 6, matching Haskell's `show` range
 * (`0.1` fixed, `0.01` exponential, `1000000.0` fixed, `10000000.0`
 * exponential); outside that range the output uses `1.0e-4`/`1.0e7` shape with
 * no `+` and no leading zeros in the exponent.
 */
export function formatFloat(value: number): string {
  if (Number.isNaN(value)) {
    return "NaN";
  }
  if (!Number.isFinite(value)) {
    return value > 0 ? "Infinity" : "-Infinity";
  }
  if (value === 0) {
    return "0.0";
  }

  const negative = value < 0;
  const exponential = Math.abs(value).toExponential();
  const match = /^(\d)(?:\.(\d+))?e([+-]?\d+)$/.exec(exponential);

  if (match === null) {
    return String(value);
  }

  const digits = `${match[1]}${match[2] ?? ""}`;
  const exponent = Number(match[3]);
  const text =
    exponent >= -1 && exponent <= 6
      ? fixedNotation(digits, exponent)
      : exponentialNotation(digits, exponent);

  return negative ? `-${text}` : text;
}

function fixedNotation(digits: string, exponent: number): string {
  if (exponent < 0) {
    return `0.${"0".repeat(-exponent - 1)}${digits}`;
  }

  const integerDigits = exponent + 1;
  if (digits.length <= integerDigits) {
    return `${digits}${"0".repeat(integerDigits - digits.length)}.0`;
  }

  return `${digits.slice(0, integerDigits)}.${digits.slice(integerDigits)}`;
}

function exponentialNotation(digits: string, exponent: number): string {
  const fraction = digits.slice(1) || "0";
  return `${digits[0]}.${fraction}e${exponent}`;
}

function printMapEntry(entry: NodeOrError<MapEntry>): string {
  if (entry.kind === "error") {
    return "";
  }
  return `${entry.key.raw}: ${printExpression(entry.value)}`;
}

function printPathPart(part: NodeOrError<PathExprPart>): string {
  if (part.kind === "error") {
    return "";
  }
  return part.kind === "pathLiteral" ? part.text : `$(${printExpression(part.expr)})`;
}
