import type {
  BinOp,
  ErrorNode,
  Expr,
  MapEntry,
  MapKey,
  NodeOrError,
  PathExprPart,
} from "../ast.js";
import { DIAGNOSTIC_MESSAGES, type Diagnostic } from "../diagnostics.js";
import type { Span } from "../source.js";
import { Cursor, type CursorOptions, type NumberToken } from "./cursor.js";

export type ParseExpressionOptions = CursorOptions;

export type ParseExpressionResult = {
  expr: Expr;
  diagnostics: Diagnostic[];
};

/**
 * Parse a complete expression from a standalone string.
 *
 * This is the internal seam used by the expression tests and by the file parser
 * in later slices. It never throws for user errors: malformed input produces
 * diagnostics and an AST with `error` holes.
 */
export function parseExpression(
  source: string,
  options: ParseExpressionOptions = {},
): ParseExpressionResult {
  const cursor = new Cursor(source, options);
  const expr = parseExpr(cursor);

  cursor.skipTrivia();
  if (!cursor.atEnd) {
    const failedAtStart = expr.kind === "error" && cursor.offset === expr.span.start;
    if (!failedAtStart) {
      reportExpected(cursor, ["end of expression"]);
    }
    cursor.offset = cursor.source.length;
  }

  return { expr, diagnostics: cursor.diagnostics };
}

/**
 * Parse one expression, consuming an optional trailing `;`.
 *
 * The cursor is left on the first token that is not part of the expression, so
 * the file grammar can use this for function bodies, allow conditions, map
 * values, and so on.
 */
export function parseExpr(cursor: Cursor): Expr {
  const expr = parseTernary(cursor);
  cursor.consume(";");
  return expr;
}

function parseTernary(cursor: Cursor): Expr {
  const cond = parseBinary(cursor, 1);

  if (cond.kind === "error") {
    return cond;
  }

  if (!cursor.consume("?")) {
    return cond;
  }

  const thenExpr = parseExpr(cursor);
  const hasColon = cursor.expect(":");

  if (!hasColon) {
    reportExpected(cursor, ["`:`"]);
  }

  const elseExpr =
    hasColon || !cursor.atEnd
      ? parseExpr(cursor)
      : errorNode({ start: cursor.offset, end: cursor.offset }, ["`:`"]);

  return {
    kind: "ternary",
    cond,
    then: thenExpr,
    else: elseExpr,
    span: { start: cond.span.start, end: elseExpr.span.end },
  };
}

type BinaryOperator = Exclude<BinOp, ".">;

const BINARY_PRECEDENCE: Record<BinaryOperator, number> = {
  "||": 1,
  "&&": 2,
  "==": 3,
  "!=": 3,
  ">": 4,
  "<": 4,
  ">=": 4,
  "<=": 4,
  is: 4,
  in: 4,
  "+": 5,
  "-": 5,
  "*": 6,
  "/": 6,
  "%": 6,
};

function parseBinary(cursor: Cursor, minPrecedence: number): Expr {
  let left = parseUnary(cursor);

  while (true) {
    cursor.skipTrivia();
    const forbidden = takeForbidden(cursor);

    if (forbidden !== null) {
      reportForbidden(cursor, forbidden);
      const replacement = forbiddenReplacement(forbidden.text);

      if (replacement === null) {
        recoverTo(cursor, [",", ")", "]", "}", ":", ";"]);
        break;
      }

      const right = parseRecoveredOperand(cursor, BINARY_PRECEDENCE[replacement] + 1);
      left = {
        kind: "binary",
        op: replacement,
        left,
        right,
        span: { start: left.span.start, end: right.span.end },
      };
      continue;
    }

    const operator = peekBinaryOperator(cursor);
    if (operator === null) {
      break;
    }

    const precedence = BINARY_PRECEDENCE[operator];
    if (precedence < minPrecedence) {
      break;
    }

    cursor.advance(operator.length);
    const right = parseBinary(cursor, precedence + 1);
    left = {
      kind: "binary",
      op: operator,
      left,
      right,
      span: { start: left.span.start, end: right.span.end },
    };
  }

  return left;
}

/**
 * Parse the right side of a forbidden operator that is being recovered as its
 * nearest valid spelling (`===` as `==`, `++` as `+`, and so on). The FW201
 * already explains the problem, so a missing operand becomes a hole instead of
 * a second diagnostic.
 */
function parseRecoveredOperand(cursor: Cursor, precedence: number): Expr {
  cursor.skipTrivia();

  if (cursor.atEnd || isRecoveryBoundary(cursor.current)) {
    return errorNode({ start: cursor.offset, end: cursor.offset }, ["an expression"]);
  }

  return parseBinary(cursor, precedence);
}

function isRecoveryBoundary(character: string | undefined): boolean {
  return (
    character === "," ||
    character === ")" ||
    character === "]" ||
    character === "}" ||
    character === ":" ||
    character === ";" ||
    character === "?"
  );
}

function peekBinaryOperator(cursor: Cursor): BinaryOperator | null {
  cursor.skipTrivia();

  for (const operator of ["||", "&&", "==", "!=", ">=", "<="] as const) {
    if (cursor.startsWith(operator)) {
      return operator;
    }
  }

  if (cursor.atKeyword("is")) {
    return "is";
  }
  if (cursor.atKeyword("in")) {
    return "in";
  }

  const character = cursor.current;
  if (
    character === ">" ||
    character === "<" ||
    character === "+" ||
    character === "-" ||
    character === "*" ||
    character === "/" ||
    character === "%"
  ) {
    return character;
  }

  return null;
}

function parseUnary(cursor: Cursor): Expr {
  cursor.skipTrivia();
  const start = cursor.offset;

  const forbidden = takeForbidden(cursor);
  if (forbidden !== null) {
    reportForbidden(cursor, forbidden);
    return errorNode(forbidden.span, ["an expression"]);
  }

  const character = cursor.current;
  if (character === "-" || character === "+" || character === "!") {
    cursor.advance();
    const operand = parseUnary(cursor);
    return {
      kind: "unary",
      op: character,
      operand,
      span: { start, end: operand.span.end },
    };
  }

  return parseDot(cursor);
}

function parseDot(cursor: Cursor): Expr {
  let left = parsePostfix(cursor);

  while (true) {
    cursor.skipTrivia();
    if (cursor.current !== ".") {
      break;
    }

    cursor.advance();
    const right = parsePostfix(cursor);
    left = {
      kind: "binary",
      op: ".",
      left,
      right,
      span: { start: left.span.start, end: right.span.end },
    };
  }

  return left;
}

function parsePostfix(cursor: Cursor): Expr {
  const atom = parseAtom(cursor);

  cursor.skipTrivia();
  if (cursor.current !== "[") {
    return atom;
  }

  const start = atom.span.start;
  cursor.advance();
  const index = parseExpr(cursor);
  let rangeEnd: Expr | null = null;

  if (cursor.consume(":")) {
    rangeEnd = parseExpr(cursor);
  }

  if (!cursor.expect("]")) {
    reportExpected(cursor, ["`]`"]);
  }

  return {
    kind: "index",
    object: atom,
    index,
    rangeEnd,
    span: { start, end: cursor.offset },
  };
}

function parseAtom(cursor: Cursor): Expr {
  const atom = tryParseAtom(cursor);
  if (atom !== null) {
    return atom;
  }

  const start = cursor.offset;
  reportExpected(cursor, ["an expression"]);
  return errorNode({ start, end: start }, ["an expression"]);
}

function tryParseAtom(cursor: Cursor): Expr | null {
  cursor.skipTrivia();
  const start = cursor.offset;

  const forbidden = takeForbidden(cursor);
  if (forbidden !== null) {
    reportForbidden(cursor, forbidden);
    return errorNode(forbidden.span, ["an expression"]);
  }

  const string = cursor.takeString();
  if (string !== null) {
    if (!string.terminated) {
      reportUnterminatedString(cursor, string.span);
      return errorNode(string.span, ["a closing quote"]);
    }
    return { kind: "string", raw: string.raw, span: string.span };
  }

  const number = cursor.takeNumber();
  if (number !== null) {
    return numberNode(cursor, number);
  }

  if (cursor.consumeKeyword("true")) {
    return { kind: "boolean", value: true, span: { start, end: cursor.offset } };
  }
  if (cursor.consumeKeyword("false")) {
    return { kind: "boolean", value: false, span: { start, end: cursor.offset } };
  }
  if (cursor.consumeKeyword("null")) {
    return { kind: "null", span: { start, end: cursor.offset } };
  }

  if (cursor.consume("[")) {
    return parseList(cursor, start);
  }
  if (cursor.consume("{")) {
    return parseMap(cursor, start);
  }
  if (cursor.current === "/") {
    cursor.advance();
    return parsePath(cursor, start);
  }
  if (cursor.consume("(")) {
    return parseGroup(cursor, start);
  }

  const name = takeDottedName(cursor);
  if (name !== null) {
    if (cursor.consume("(")) {
      return parseCall(cursor, name, start);
    }
    return { kind: "var", name, span: { start, end: cursor.offset } };
  }

  return null;
}

function takeDottedName(cursor: Cursor): string | null {
  cursor.skipTrivia();
  const first = cursor.takeIdentifier();
  if (first === null) {
    return null;
  }

  const parts = [first];
  while (true) {
    const checkpoint = cursor.save();
    cursor.skipTrivia();

    if (cursor.current !== ".") {
      cursor.restore(checkpoint);
      break;
    }

    cursor.advance();
    const next = cursor.takeIdentifier();
    if (next === null) {
      cursor.restore(checkpoint);
      break;
    }

    parts.push(next);
  }

  return parts.join(".");
}

function parseList(cursor: Cursor, start: number): Expr {
  const elements: Expr[] = [];

  cursor.skipTrivia();
  if (cursor.consume("]")) {
    return { kind: "list", elements, span: { start, end: cursor.offset } };
  }

  while (true) {
    elements.push(parseExpr(cursor));
    if (!cursor.consume(",")) {
      break;
    }
  }

  if (!cursor.expect("]")) {
    reportExpected(cursor, ["`]`"]);
  }

  return { kind: "list", elements, span: { start, end: cursor.offset } };
}

function parseMap(cursor: Cursor, start: number): Expr {
  const entries: NodeOrError<MapEntry>[] = [];

  cursor.skipTrivia();
  if (cursor.consume("}")) {
    return { kind: "map", entries, span: { start, end: cursor.offset } };
  }

  while (true) {
    entries.push(parseMapEntry(cursor));
    if (!cursor.consume(",")) {
      break;
    }
  }

  if (!cursor.expect("}")) {
    reportExpected(cursor, ["`}`"]);
  }

  return { kind: "map", entries, span: { start, end: cursor.offset } };
}

function parseMapEntry(cursor: Cursor): NodeOrError<MapEntry> {
  cursor.skipTrivia();
  const start = cursor.offset;

  const forbidden = takeForbidden(cursor);
  if (forbidden !== null) {
    reportForbidden(cursor, forbidden);
    recoverTo(cursor, [",", "}"]);
    return errorNode(forbidden.span, ["a map key"]);
  }

  const key = parseMapKey(cursor);
  if (key === null) {
    reportExpected(cursor, ["a map key"]);
    recoverTo(cursor, [",", "}"]);
    return errorNode({ start, end: cursor.offset }, ["a map key"]);
  }

  if (!cursor.expect(":")) {
    const found = foundAt(cursor);
    cursor.report({
      code: "FW101",
      severity: "error",
      message: DIAGNOSTIC_MESSAGES.missingColon,
      span: found.span,
      label: `found ${quoteFound(found.text)}`,
      found: found.text,
      help: ['map entries look like `{ "key": value }`'],
    });
    recoverTo(cursor, [",", "}"]);
    return {
      kind: "mapEntry",
      key,
      value: errorNode({ start: cursor.offset, end: cursor.offset }, [":"]),
      span: { start, end: cursor.offset },
    };
  }

  const value = parseExpr(cursor);
  return {
    kind: "mapEntry",
    key,
    value,
    span: { start, end: value.span.end },
  };
}

function parseMapKey(cursor: Cursor): MapKey | null {
  cursor.skipTrivia();
  const start = cursor.offset;
  const character = cursor.current;

  if (character === '"') {
    const string = cursor.takeString();
    if (string === null) {
      return null;
    }
    if (!string.terminated) {
      reportUnterminatedString(cursor, string.span);
    }
    return { kind: "mapKey", raw: string.raw, quoted: true, span: string.span };
  }

  if (character === undefined || !/[A-Za-z0-9_]/.test(character)) {
    return null;
  }

  while (!cursor.atEnd && /[A-Za-z0-9_]/.test(cursor.current!)) {
    cursor.advance();
  }

  return {
    kind: "mapKey",
    raw: `"${cursor.source.slice(start, cursor.offset)}"`,
    quoted: false,
    span: { start, end: cursor.offset },
  };
}

function parseCall(cursor: Cursor, name: string, start: number): Expr {
  const args: Expr[] = [];

  cursor.skipTrivia();
  if (cursor.consume(")")) {
    return { kind: "call", name, args, span: { start, end: cursor.offset } };
  }

  while (true) {
    args.push(parseExpr(cursor));
    if (!cursor.consume(",")) {
      break;
    }
  }

  if (!cursor.expect(")")) {
    reportExpected(cursor, ["`)`"]);
  }

  return { kind: "call", name, args, span: { start, end: cursor.offset } };
}

function parseGroup(cursor: Cursor, start: number): Expr {
  const expr = parseExpr(cursor);

  if (!cursor.expect(")")) {
    reportExpected(cursor, ["`)`"]);
  }

  return { kind: "group", expr, span: { start, end: cursor.offset } };
}

function parsePath(cursor: Cursor, start: number): Expr {
  const parts: NodeOrError<PathExprPart>[] = [];

  const first = parsePathPart(cursor);
  if (first === null) {
    reportExpected(cursor, ["a path segment", "`$(expr)`"]);
    parts.push(errorNode({ start: cursor.offset, end: cursor.offset }, ["a path segment"]));
    return { kind: "path", parts, span: { start, end: cursor.offset } };
  }
  parts.push(first);

  while (true) {
    const checkpoint = cursor.save();
    if (!cursor.consume("/")) {
      cursor.restore(checkpoint);
      break;
    }

    const part = parsePathPart(cursor);
    if (part === null) {
      cursor.restore(checkpoint);
      break;
    }
    parts.push(part);
  }

  return { kind: "path", parts, span: { start, end: cursor.offset } };
}

const PATH_SEGMENT = /[\p{L}\p{Nd}_-]+/uy;

function parsePathPart(cursor: Cursor): PathExprPart | null {
  cursor.skipTrivia();
  const start = cursor.offset;

  if (cursor.current === "$" && cursor.peek(1) === "(") {
    cursor.advance(2);
    const expr = parseExpr(cursor);
    if (!cursor.expect(")")) {
      reportExpected(cursor, ["`)`"]);
    }
    return {
      kind: "pathInterpolation",
      expr,
      span: { start, end: cursor.offset },
    };
  }

  PATH_SEGMENT.lastIndex = cursor.offset;
  const match = PATH_SEGMENT.exec(cursor.source);
  if (match === null) {
    return null;
  }

  cursor.advance(match[0].length);

  return {
    kind: "pathLiteral",
    text: match[0],
    span: { start, end: cursor.offset },
  };
}

function numberNode(cursor: Cursor, token: NumberToken): Expr {
  const value = Number(token.normalized);

  if (token.kind === "int" && !Number.isSafeInteger(value)) {
    cursor.report({
      code: "FW209",
      severity: "error",
      message: DIAGNOSTIC_MESSAGES.unsafeInteger,
      span: token.span,
      label: `found \`${token.normalized}\``,
      found: token.normalized,
      help: ["JavaScript can represent integers exactly up to 2^53 - 1"],
    });
  }

  return {
    kind: "number",
    value,
    numberKind: token.kind,
    span: token.span,
  };
}

const FORBIDDEN_TOKENS = ["===", "++", "--", "**", "#", "~"] as const;

function takeForbidden(cursor: Cursor): { text: string; span: Span } | null {
  cursor.skipTrivia();

  for (const token of FORBIDDEN_TOKENS) {
    if (cursor.startsWith(token)) {
      const start = cursor.offset;
      cursor.advance(token.length);
      return { text: token, span: { start, end: cursor.offset } };
    }
  }

  return null;
}

function forbiddenReplacement(token: string): BinaryOperator | null {
  switch (token) {
    case "===":
      return "==";
    case "++":
      return "+";
    case "--":
      return "-";
    case "**":
      return "*";
    default:
      return null;
  }
}

function reportForbidden(cursor: Cursor, token: { text: string; span: Span }): void {
  const diagnostic: Omit<Diagnostic, "fileName"> = {
    code: "FW201",
    severity: "error",
    message: DIAGNOSTIC_MESSAGES.forbiddenSymbol(token.text),
    span: token.span,
    found: token.text,
  };

  if (token.text === "===") {
    diagnostic.label = "use `==` instead";
    diagnostic.help = [
      "Firestore rules have no strict-equality operator; `==` is the equality test",
    ];
  }

  cursor.report(diagnostic);
}

function reportUnterminatedString(cursor: Cursor, span: Span): void {
  cursor.report({
    code: "FW100",
    severity: "error",
    message: "unterminated string",
    span,
    label: "add a closing quote",
    help: ["strings are single- or double-quoted and must be closed before end of input"],
  });
}

function reportExpected(cursor: Cursor, expected: string[]): void {
  const found = foundAt(cursor);
  const foundText = quoteFound(found.text);
  const base = {
    code: "FW100",
    severity: "error" as const,
    span: found.span,
    label: `found ${foundText}`,
    found: found.text,
  };

  if (expected.length === 1) {
    cursor.report({
      ...base,
      message: DIAGNOSTIC_MESSAGES.syntax(expected[0]!, foundText),
    });
    return;
  }

  cursor.report({
    ...base,
    message: DIAGNOSTIC_MESSAGES.unexpected(foundText),
    expected,
  });
}

function foundAt(cursor: Cursor): { text: string; span: Span } {
  cursor.skipTrivia();
  const start = cursor.offset;

  if (cursor.atEnd) {
    return { text: "end of input", span: { start, end: start } };
  }

  for (const token of ["===", "++", "--", "**", "||", "&&", "==", "!=", ">=", "<="] as const) {
    if (cursor.startsWith(token)) {
      return { text: token, span: { start, end: start + token.length } };
    }
  }

  const codePoint = cursor.source.codePointAt(start);
  const character = codePoint === undefined ? "" : String.fromCodePoint(codePoint);

  if (/[A-Za-z_$]/.test(character)) {
    let end = start + 1;
    while (end < cursor.source.length && /[A-Za-z0-9_$]/.test(cursor.source[end]!)) {
      end += 1;
    }
    return { text: cursor.source.slice(start, end), span: { start, end } };
  }

  if (/[0-9]/.test(character)) {
    let end = start + 1;
    while (end < cursor.source.length && /[0-9]/.test(cursor.source[end]!)) {
      end += 1;
    }
    if (cursor.source[end] === "." && /[0-9]/.test(cursor.source[end + 1] ?? "")) {
      end += 1;
      while (end < cursor.source.length && /[0-9]/.test(cursor.source[end]!)) {
        end += 1;
      }
    }
    return { text: cursor.source.slice(start, end), span: { start, end } };
  }

  if (character === '"' || character === "'") {
    let end = start + 1;
    while (end < cursor.source.length) {
      const current = cursor.source[end]!;
      if (current === character) {
        end += 1;
        break;
      }
      if (current === "\\" && cursor.source[end + 1] === character) {
        end += 2;
        continue;
      }
      end += 1;
    }
    return { text: cursor.source.slice(start, end), span: { start, end } };
  }

  return { text: character, span: { start, end: start + character.length } };
}

function quoteFound(text: string): string {
  return text === "end of input" ? text : `\`${text}\``;
}

function errorNode(span: Span, expected?: string[]): ErrorNode {
  return expected === undefined ? { kind: "error", span } : { kind: "error", span, expected };
}

function recoverTo(cursor: Cursor, delimiters: string[]): void {
  while (!cursor.atEnd) {
    cursor.skipTrivia();
    if (cursor.atEnd) {
      return;
    }

    const character = cursor.current!;
    if (delimiters.includes(character)) {
      return;
    }

    if (character === '"' || character === "'") {
      cursor.takeString();
      continue;
    }

    cursor.advance();
  }
}
