import type {
  AllowDirective,
  AllowOp,
  ErrorNode,
  Expr,
  FunctionDef,
  Identifier,
  LetBinding,
  MatchDef,
  NodeOrError,
  OptionVar,
  PathBodyItem,
  PathPart,
  TopLevel,
  TypeAlias,
  TypeRef,
} from "../ast.js";
import { DIAGNOSTIC_CODES, DIAGNOSTIC_HELP, DIAGNOSTIC_MESSAGES } from "../diagnostics.js";
import { isTriviaCharacter } from "../source.js";
import { identifier, type Cursor } from "./cursor.js";
import { parseExpr } from "./expressions.js";
import {
  errorNode,
  foundAt,
  isIdentifierStart,
  isOptionVarStart,
  isTopLevelStart,
  quoteFound,
  recoverTo,
  recoverToSync,
  reportExpected,
  reportUnterminatedString,
} from "./recovery.js";
import { parseTypeUnion } from "./types.js";

/**
 * Parse every top-level declaration in the file, in any order.
 *
 * A declaration that cannot be parsed becomes an `error` hole and recovery
 * resumes at the next sync point or top-level start, so one run can report
 * several independent syntax errors.
 */
export function parseFile(cursor: Cursor): TopLevel[] {
  const declarations: TopLevel[] = [];

  while (true) {
    cursor.skipTrivia();

    if (cursor.atEnd) {
      break;
    }

    const before = cursor.offset;
    const declaration = parseTopLevel(cursor);

    if (declaration !== null) {
      declarations.push(declaration);
    } else {
      const start = cursor.offset;
      reportTopLevelExpected(cursor);
      recoverToSync(cursor, { topLevelStarts: true });
      declarations.push(errorNode({ start, end: cursor.offset }, ["a top-level declaration"]));

      if (
        cursor.current === ";" ||
        cursor.current === "}" ||
        cursor.current === ")" ||
        cursor.current === "]" ||
        cursor.current === ","
      ) {
        cursor.advance();
      }
    }

    if (cursor.offset === before) {
      cursor.advance();
    }
  }

  return declarations;
}

function parseTopLevel(cursor: Cursor): TopLevel | null {
  cursor.skipTrivia();

  if (cursor.atEnd) {
    return null;
  }

  if (isOptionVarStart(cursor)) {
    return parseOptionVar(cursor);
  }

  if (cursor.atKeyword("type")) {
    return parseTypeAlias(cursor);
  }

  if (cursor.atKeyword("function")) {
    return parseFunction(cursor);
  }

  if (cursor.atKeyword("match")) {
    return parseMatch(cursor);
  }

  return null;
}

function reportTopLevelExpected(cursor: Cursor): void {
  const found = foundAt(cursor);

  cursor.report({
    code: DIAGNOSTIC_CODES.expectedTopLevel,
    severity: "error",
    message: DIAGNOSTIC_MESSAGES.expectedTopLevel,
    span: found.span,
    label: `found ${quoteFound(found.text)}`,
    found: found.text,
    help: [...DIAGNOSTIC_HELP.expectedTopLevel()],
  });
}

function parseOptionVar(cursor: Cursor): OptionVar {
  cursor.skipTrivia();
  const start = cursor.offset;
  const name = takeOptionVarName(cursor);

  if (name === null) {
    // `isOptionVarStart` guarantees a name, but keep the parser total.
    reportExpected(cursor, ["an option name"]);
    return {
      kind: "option",
      name: identifier("", start, start),
      value: { raw: "", kind: "string" },
      span: { start, end: start },
    };
  }

  const nameIdentifier = identifier(name, start, cursor.offset);
  cursor.expect("=");

  let value: { raw: string; kind: "string" | "number" };
  let valueEnd: number;
  const string = cursor.takeString();

  if (string !== null) {
    if (!string.terminated) {
      reportUnterminatedString(cursor, string.span);
    }
    value = { raw: string.raw, kind: "string" };
    valueEnd = string.span.end;
  } else {
    let digits = "";
    while (!cursor.atEnd && /[0-9]/.test(cursor.current!)) {
      digits += cursor.current;
      cursor.advance();
    }

    if (digits === "") {
      reportExpected(cursor, ["a configuration option value"]);
      value = { raw: "", kind: "string" };
    } else {
      value = { raw: digits, kind: "number" };
    }
    valueEnd = cursor.offset;
  }

  const hasSemicolon = cursor.consume(";");

  return {
    kind: "option",
    name: nameIdentifier,
    value,
    span: { start, end: hasSemicolon ? cursor.offset : valueEnd },
  };
}

function takeOptionVarName(cursor: Cursor): string | null {
  cursor.skipTrivia();
  const start = cursor.offset;

  if (!/[A-Za-z_]/.test(cursor.current ?? "")) {
    return null;
  }

  cursor.advance();
  while (!cursor.atEnd && /[A-Za-z0-9_]/.test(cursor.current!)) {
    cursor.advance();
  }

  return cursor.source.slice(start, cursor.offset);
}

function parseTypeAlias(cursor: Cursor): TypeAlias | ErrorNode {
  cursor.skipTrivia();
  const start = cursor.offset;
  cursor.consumeKeyword("type");
  cursor.skipTrivia();
  const nameStart = cursor.offset;
  const name = cursor.takeIdentifier();

  if (name === null) {
    reportExpected(cursor, ["a type name"]);
    recoverToSync(cursor, { topLevelStarts: true });
    return errorNode({ start, end: cursor.offset }, ["a type name"]);
  }

  const nameIdentifier = identifier(name, nameStart, cursor.offset);

  if (!cursor.expect("=")) {
    reportMissingTypeEquals(cursor);
  }

  const definition = parseTypeUnion(cursor);
  const definitionEnd = definition.at(-1)?.span.end ?? cursor.offset;
  const hasSemicolon = cursor.consume(";");

  return {
    kind: "typeAlias",
    name: nameIdentifier,
    definition,
    span: { start, end: hasSemicolon ? cursor.offset : definitionEnd },
  };
}

function reportMissingTypeEquals(cursor: Cursor): void {
  const found = foundAt(cursor);

  cursor.report({
    code: DIAGNOSTIC_CODES.missingEquals,
    severity: "error",
    message: DIAGNOSTIC_MESSAGES.missingTypeEquals,
    span: found.span,
    label: `found ${quoteFound(found.text)}`,
    found: found.text,
    help: [...DIAGNOSTIC_HELP.missingTypeEquals()],
  });
}

function parseFunction(cursor: Cursor): FunctionDef | ErrorNode {
  cursor.skipTrivia();
  const start = cursor.offset;
  cursor.consumeKeyword("function");
  cursor.skipTrivia();
  const nameStart = cursor.offset;
  const name = cursor.takeIdentifier();

  if (name === null) {
    reportExpected(cursor, ["a function name"]);
    recoverFunctionBlock(cursor);
    return errorNode({ start, end: cursor.offset }, ["a function name"]);
  }

  const nameIdentifier = identifier(name, nameStart, cursor.offset);
  const params: Identifier[] = [];

  let hasParameters = cursor.expect("(");

  if (!hasParameters) {
    reportExpected(cursor, ["`(`"]);
    recoverTo(cursor, ["(", "{", "}", ";"]);
    hasParameters = cursor.consume("(");
  }

  if (hasParameters) {
    cursor.skipTrivia();

    if (cursor.current !== ")") {
      while (true) {
        cursor.skipTrivia();
        const parameterStart = cursor.offset;
        const parameter = cursor.takeIdentifier();

        if (parameter === null) {
          reportExpected(cursor, ["a parameter name"]);
          break;
        }

        params.push(identifier(parameter, parameterStart, cursor.offset));

        if (!cursor.consume(",")) {
          break;
        }
      }
    }

    if (!cursor.expect(")")) {
      reportExpected(cursor, ["`)`"]);
      recoverTo(cursor, [")", "{", "}", ";"]);
      cursor.consume(")");
    }
  }

  let hasBody = cursor.expect("{");

  if (!hasBody) {
    reportExpected(cursor, ["`{`"]);
    recoverTo(cursor, ["{", "}", ";"]);
    hasBody = cursor.consume("{");
  }

  const lets: NodeOrError<LetBinding>[] = [];

  let body: Expr;

  if (hasBody) {
    while (cursor.atKeyword("let")) {
      lets.push(parseLetBinding(cursor));
    }

    cursor.consumeKeyword("return");
    body = parseExpr(cursor);

    if (!cursor.expect("}")) {
      reportExpected(cursor, ["`}`"]);
      recoverToSync(cursor, { topLevelStarts: true });
      cursor.consume("}");
    }
  } else {
    body = errorNode({ start: cursor.offset, end: cursor.offset }, ["an expression"]);

    if (cursor.current === "}") {
      cursor.advance();
    }
  }

  return {
    kind: "function",
    name: nameIdentifier,
    params,
    lets,
    body,
    span: { start, end: cursor.offset },
  };
}

function parseLetBinding(cursor: Cursor): NodeOrError<LetBinding> {
  cursor.skipTrivia();
  const start = cursor.offset;
  cursor.consumeKeyword("let");

  const name = parseLetName(cursor);

  if (!cursor.expect("=")) {
    reportExpected(cursor, ["`=`"]);
    recoverTo(cursor, ["=", ";", "}"]);
    cursor.consume("=");
  }

  const value = parseExpr(cursor);

  return {
    kind: "let",
    name,
    value,
    span: { start, end: value.span.end },
  };
}

/**
 * Capture the raw `let` name up to `=` or the end of the block.
 *
 * The name is not an expression: upstream parsed it with the expression
 * grammar, so `let true = …`, `let a.b = …`, and `let a; = …` could reach the
 * generator. Keeping the raw text lets the validator report FW208 for all of
 * them. Trivia inside the region is skipped so a comment before `=` does not
 * turn a valid name into an invalid one.
 */
function parseLetName(cursor: Cursor): Identifier {
  cursor.skipTrivia();
  const start = cursor.offset;
  let raw = "";
  let end = start;
  let pendingSpace = false;

  while (!cursor.atEnd && cursor.current !== "=" && cursor.current !== "}") {
    if (cursor.current === "/" && cursor.peek(1) === "/") {
      cursor.skipTrivia();
      pendingSpace = true;
      continue;
    }

    if (isTriviaCharacter(cursor.current)) {
      cursor.skipTrivia();
      pendingSpace = true;
      continue;
    }

    const chunkStart = cursor.offset;

    if (cursor.current === '"' || cursor.current === "'") {
      cursor.takeString();
    } else {
      cursor.advance();
    }

    if (raw !== "" && pendingSpace) {
      raw += " ";
    }

    raw += cursor.source.slice(chunkStart, cursor.offset);
    end = cursor.offset;
    pendingSpace = false;
  }

  return { kind: "ident", name: raw, raw, span: { start, end } };
}

function parseMatch(cursor: Cursor): MatchDef {
  cursor.skipTrivia();
  const start = cursor.offset;
  cursor.consumeKeyword("match");
  cursor.consume("/");

  const parts: PathPart[] = [];

  while (true) {
    const part = parsePathPart(cursor);

    if (part === null) {
      break;
    }

    parts.push(part);

    if (!cursor.consume("/")) {
      break;
    }
  }

  if (parts.length === 0) {
    reportExpected(cursor, ["a path after `match`"]);
    parts.push(errorNode({ start: cursor.offset, end: cursor.offset }, ["a path part"]));
  }

  let type: TypeRef[] | null = null;

  if (cursor.consumeKeyword("is")) {
    type = parseTypeUnion(cursor);
  }

  let hasBody = cursor.expect("{");

  if (!hasBody) {
    reportExpected(cursor, ["`{`"]);
    recoverTo(cursor, ["{", "}", ";"]);
    hasBody = cursor.consume("{");
  }

  const body: PathBodyItem[] = [];

  if (hasBody) {
    while (true) {
      cursor.skipTrivia();

      if (cursor.atEnd || cursor.current === "}") {
        break;
      }

      if (cursor.current === ";") {
        cursor.advance();
        continue;
      }

      if (cursor.current === "," || cursor.current === ")" || cursor.current === "]") {
        reportExpected(cursor, ["`allow`", "`match`", "`function`", "`}`"]);
        cursor.advance();
        continue;
      }

      if (cursor.atKeyword("allow")) {
        body.push(parseAllow(cursor));
        continue;
      }

      if (cursor.atKeyword("match")) {
        body.push(parseMatch(cursor));
        continue;
      }

      if (cursor.atKeyword("function")) {
        body.push(parseFunction(cursor));
        continue;
      }

      if (isTopLevelStart(cursor)) {
        break;
      }

      const holeStart = cursor.offset;
      reportExpected(cursor, ["`allow`", "`match`", "`function`", "`}`"]);
      recoverToSync(cursor, { topLevelStarts: true });
      body.push(
        errorNode({ start: holeStart, end: cursor.offset }, ["`allow`", "`match`", "`function`"]),
      );

      if (isTopLevelStart(cursor)) {
        break;
      }
    }

    if (!cursor.expect("}")) {
      reportExpected(cursor, ["`}`"]);
      recoverToSync(cursor, { topLevelStarts: true });
      cursor.consume("}");
    }
  } else if (cursor.current === "}") {
    cursor.advance();
  }

  return {
    kind: "match",
    parts,
    type,
    body,
    span: { start, end: cursor.offset },
  };
}

function parsePathPart(cursor: Cursor): PathPart | null {
  cursor.skipTrivia();
  const start = cursor.offset;

  if (cursor.current === "{") {
    cursor.advance();
    cursor.skipTrivia();
    const nameStart = cursor.offset;
    const name = cursor.takeIdentifier();

    if (name === null) {
      reportExpected(cursor, ["a path variable name"]);
      recoverTo(cursor, ["}"]);
      cursor.consume("}");
      return errorNode({ start, end: cursor.offset }, ["a path variable name"]);
    }

    const nameIdentifier = identifier(name, nameStart, cursor.offset);

    if (cursor.consume("=**")) {
      if (!cursor.expect("}")) {
        reportExpected(cursor, ["`}`"]);
        recoverTo(cursor, ["}"]);
        cursor.consume("}");
      }

      return {
        kind: "pathWildcard",
        name: nameIdentifier,
        span: { start, end: cursor.offset },
      };
    }

    if (!cursor.expect("}")) {
      reportExpected(cursor, ["`}`"]);
      recoverTo(cursor, ["}"]);
      cursor.consume("}");
    }

    return {
      kind: "pathVariable",
      name: nameIdentifier,
      span: { start, end: cursor.offset },
    };
  }

  if (!/[A-Za-z0-9_$]/.test(cursor.current ?? "")) {
    return null;
  }

  cursor.advance();
  while (!cursor.atEnd && /[A-Za-z0-9_$:-]/.test(cursor.current!)) {
    cursor.advance();
  }

  return {
    kind: "pathStatic",
    name: cursor.source.slice(start, cursor.offset),
    span: { start, end: cursor.offset },
  };
}

function parseAllow(cursor: Cursor): AllowDirective {
  cursor.skipTrivia();
  const start = cursor.offset;
  cursor.consumeKeyword("allow");

  const ops: AllowOp[] = [];
  let opsEnd = cursor.offset;

  while (true) {
    const op = takeAllowOp(cursor);

    if (op === null) {
      reportExpected(cursor, [
        "`read`",
        "`get`",
        "`list`",
        "`write`",
        "`create`",
        "`update`",
        "`delete`",
      ]);

      if (isIdentifierStart(cursor.current)) {
        cursor.takeIdentifier();
      } else {
        break;
      }
    } else {
      ops.push(op);
      opsEnd = cursor.offset;
    }

    if (!cursor.consume(",")) {
      break;
    }
  }

  let condition: Expr | null = null;

  if (cursor.consume(":")) {
    cursor.consumeKeyword("if");
    condition = parseExpr(cursor);
  }

  const conditionEnd = condition?.span.end ?? opsEnd;
  const hasSemicolon = cursor.consume(";");

  return {
    kind: "allow",
    ops,
    condition,
    span: { start, end: hasSemicolon ? cursor.offset : conditionEnd },
  };
}

function takeAllowOp(cursor: Cursor): AllowOp | null {
  for (const op of ["read", "get", "list", "write", "create", "update", "delete"] as const) {
    if (cursor.consumeKeyword(op)) {
      return op;
    }
  }

  return null;
}

/**
 * Skip a malformed function header and its balanced body.
 *
 * A missing function name otherwise leaves `(abc) {}` to be reported as three
 * unrelated top-level errors. Skipping the block keeps the recovery hole
 * scoped to the declaration that failed.
 */
function recoverFunctionBlock(cursor: Cursor): void {
  while (!cursor.atEnd) {
    cursor.skipTrivia();

    if (cursor.current === "{") {
      break;
    }

    if (cursor.current === "}" || isTopLevelStart(cursor)) {
      return;
    }

    if (cursor.current === '"' || cursor.current === "'") {
      cursor.takeString();
      continue;
    }

    cursor.advance();
  }

  if (cursor.current !== "{") {
    return;
  }

  let depth = 0;

  while (!cursor.atEnd) {
    const character = cursor.current;

    if (character === "{") {
      depth += 1;
      cursor.advance();
      continue;
    }

    if (character === "}") {
      depth -= 1;
      cursor.advance();

      if (depth === 0) {
        return;
      }
      continue;
    }

    if (character === '"' || character === "'") {
      cursor.takeString();
      continue;
    }

    cursor.advance();
  }
}
