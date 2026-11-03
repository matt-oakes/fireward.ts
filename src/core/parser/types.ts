import type {
  Field,
  Identifier,
  InlineType,
  NodeOrError,
  TupleElement,
  TypeRef,
  Validation,
  ValidationMethod,
} from "../ast.js";
import { DIAGNOSTIC_HELP, DIAGNOSTIC_LABELS, DIAGNOSTIC_MESSAGES } from "../diagnostics.js";
import { parseExpr } from "./expressions.js";
import type { Cursor } from "./cursor.js";
import {
  errorNode,
  foundAt,
  isIdentifierStart,
  isTopLevelStart,
  quoteFound,
  recoverToSync,
  reportExpected,
  reportUnterminatedString,
} from "./recovery.js";

/**
 * Parse a type union: one or more type references separated by `|`.
 *
 * A missing type is reported and represented by an `error` hole so callers can
 * keep building the surrounding node.
 */
export function parseTypeUnion(cursor: Cursor): TypeRef[] {
  const types: TypeRef[] = [];
  const first = parseTypeRef(cursor);

  if (first === null) {
    reportExpected(cursor, ["a type"]);
    return [errorNode({ start: cursor.offset, end: cursor.offset }, ["a type"])];
  }

  types.push(first);

  while (cursor.consume("|")) {
    const next = parseTypeRef(cursor);

    if (next === null) {
      reportExpected(cursor, ["a type"]);
      types.push(errorNode({ start: cursor.offset, end: cursor.offset }, ["a type"]));
      break;
    }

    types.push(next);
  }

  return types;
}

/**
 * Parse a single type reference, including an optional list suffix.
 *
 * Returns `null` without consuming input when the cursor is not at a type.
 */
function parseTypeRef(cursor: Cursor): TypeRef | null {
  cursor.skipTrivia();
  const start = cursor.offset;
  let base: TypeRef | null;

  if (cursor.current === "(") {
    base = parseGroupType(cursor, start);
  } else if (cursor.current === "[") {
    base = parseTupleType(cursor, start);
  } else if (cursor.current === "{") {
    base = parseInlineType(cursor, start);
  } else {
    base = parseAtomType(cursor);
  }

  if (base === null) {
    return null;
  }

  return parseListSuffix(cursor, base);
}

function parseAtomType(cursor: Cursor): TypeRef | null {
  const literal = parseLiteralType(cursor);

  if (literal !== null) {
    return literal;
  }

  cursor.skipTrivia();
  const start = cursor.offset;
  const name = cursor.takeIdentifier();

  if (name === null) {
    return null;
  }

  return {
    kind: "typeName",
    name: identifier(name, start, cursor.offset),
    span: { start, end: cursor.offset },
  };
}

function parseGroupType(cursor: Cursor, start: number): TypeRef {
  cursor.advance();

  const types = parseTypeUnion(cursor);

  if (!cursor.expect(")")) {
    reportExpected(cursor, ["`)`"]);
  }

  return { kind: "groupType", types, span: { start, end: cursor.offset } };
}

function parseTupleType(cursor: Cursor, start: number): TypeRef {
  cursor.advance();

  const elements: NodeOrError<TupleElement>[] = [];

  cursor.skipTrivia();
  if (cursor.current === "]") {
    reportExpected(cursor, ["a tuple element"]);
    elements.push(errorNode({ start: cursor.offset, end: cursor.offset }, ["a tuple element"]));
    cursor.advance();
    return { kind: "tupleType", elements, span: { start, end: cursor.offset } };
  }

  while (true) {
    const elementStart = cursor.offset;
    const types = parseTypeUnion(cursor);
    const typesEnd = types.at(-1)?.span.end ?? cursor.offset;
    const optional = cursor.consume("?");

    elements.push({
      kind: "tupleElement",
      required: !optional,
      types,
      span: { start: elementStart, end: optional ? cursor.offset : typesEnd },
    });

    if (!cursor.consume(",")) {
      if (cursor.current === ";") {
        reportExpected(cursor, ["`,`", "`]`"]);
        cursor.advance();
        continue;
      }
      break;
    }

    cursor.skipTrivia();
    if (cursor.current === "]") {
      reportExpected(cursor, ["a tuple element"]);
      elements.push(errorNode({ start: cursor.offset, end: cursor.offset }, ["a tuple element"]));
      break;
    }
  }

  if (!cursor.expect("]")) {
    reportExpected(cursor, ["`]`"]);
  }

  return { kind: "tupleType", elements, span: { start, end: cursor.offset } };
}

function parseInlineType(cursor: Cursor, start: number): InlineType {
  cursor.advance();

  const fields: NodeOrError<Field>[] = [];
  const validations: NodeOrError<Validation>[] = [];
  let inValidations = false;

  while (true) {
    cursor.skipTrivia();

    if (cursor.atEnd || cursor.current === "}") {
      break;
    }

    if (cursor.current === ",") {
      cursor.advance();
      continue;
    }

    if (cursor.current === ";") {
      reportExpected(cursor, ["a field name", "`allow`", "`}`"]);
      cursor.advance();
      continue;
    }

    if (cursor.current === ")" || cursor.current === "]") {
      reportExpected(cursor, ["a field name", "`allow`", "`}`"]);
      cursor.advance();
      continue;
    }

    if (isTopLevelStart(cursor) && !isFieldStart(cursor)) {
      break;
    }

    if (!inValidations && atValidationStart(cursor)) {
      inValidations = true;
      continue;
    }

    if (inValidations) {
      if (atValidationStart(cursor)) {
        validations.push(parseValidation(cursor));
        continue;
      }

      const holeStart = cursor.offset;
      reportExpected(cursor, ["`allow`", "`}`"]);
      recoverToSync(cursor, { topLevelStarts: true });
      validations.push(errorNode({ start: holeStart, end: cursor.offset }, ["`allow`"]));

      if (isTopLevelStart(cursor)) {
        break;
      }
      continue;
    }

    const field = parseField(cursor);
    fields.push(field);

    if (field.kind === "error" && isTopLevelStart(cursor)) {
      break;
    }
  }

  if (!cursor.expect("}")) {
    reportExpected(cursor, ["`}`"]);
    recoverToSync(cursor, { topLevelStarts: true });
  }

  return { kind: "inlineType", fields, validations, span: { start, end: cursor.offset } };
}

function parseField(cursor: Cursor): NodeOrError<Field> {
  cursor.skipTrivia();
  const start = cursor.offset;
  const readonly = cursor.consumeKeyword("readonly");
  const name = parseFieldName(cursor);

  if (name === null) {
    reportExpected(cursor, ["a field name"]);
    recoverToSync(cursor, { topLevelStarts: true });
    return errorNode({ start, end: cursor.offset }, ["a field name"]);
  }

  const required = !cursor.consume("?");

  if (!cursor.expect(":")) {
    reportMissingFieldColon(cursor);
    recoverToSync(cursor, { topLevelStarts: true });
    return errorNode({ start, end: cursor.offset }, [":"]); // FW101
  }

  const isConst = cursor.consumeKeyword("const");
  const types = parseTypeUnion(cursor);

  return {
    kind: "field",
    name,
    required,
    readonly,
    const: isConst,
    types,
    span: { start, end: types.at(-1)?.span.end ?? cursor.offset },
  };
}

function reportMissingFieldColon(cursor: Cursor): void {
  const found = foundAt(cursor);

  cursor.report({
    code: "FW101",
    severity: "error",
    message: DIAGNOSTIC_MESSAGES.missingFieldColon,
    span: found.span,
    label: `found ${quoteFound(found.text)}`,
    found: found.text,
    help: [...DIAGNOSTIC_HELP.missingFieldColon()],
  });
}

function parseFieldName(cursor: Cursor): Identifier | null {
  cursor.skipTrivia();
  const start = cursor.offset;
  const string = cursor.takeString();

  if (string !== null) {
    if (!string.terminated) {
      reportUnterminatedString(cursor, string.span);
    }

    const name = string.terminated ? string.raw.slice(1, -1) : string.raw.slice(1);

    return {
      kind: "ident",
      name,
      raw: string.raw,
      span: string.span,
    };
  }

  const name = cursor.takeIdentifier();

  if (name === null) {
    return null;
  }

  return identifier(name, start, cursor.offset);
}

function parseValidation(cursor: Cursor): Validation {
  cursor.skipTrivia();
  const start = cursor.offset;
  cursor.consumeKeyword("allow");

  const methods: ValidationMethod[] = [];

  while (true) {
    const method = takeValidationMethod(cursor);

    if (method === null) {
      reportExpected(cursor, ["`create`", "`update`", "`delete`", "`write`"]);

      if (isIdentifierStart(cursor.current)) {
        cursor.takeIdentifier();
      } else {
        break;
      }
    } else {
      methods.push(method);
    }

    if (!cursor.consume(",")) {
      break;
    }
  }

  if (!cursor.expect(":")) {
    reportExpected(cursor, ["`:`"]);
    recoverToColon(cursor);
    cursor.consume(":");
  }

  cursor.consumeKeyword("if");
  const body = parseExpr(cursor);

  return {
    kind: "validation",
    methods,
    body,
    span: { start, end: body.span.end },
  };
}

function takeValidationMethod(cursor: Cursor): ValidationMethod | null {
  for (const method of ["create", "update", "delete", "write"] as const) {
    if (cursor.consumeKeyword(method)) {
      return method;
    }
  }

  return null;
}

/**
 * True when the cursor is at a field name (quoted or bare) followed by an
 * optional `?` and a `:`.
 *
 * This distinguishes a field legitimately named `type`, `function`, or `match`
 * from a top-level declaration that signals a missing `}`.
 */
function isFieldStart(cursor: Cursor): boolean {
  const checkpoint = cursor.save();
  cursor.skipTrivia();

  const string = cursor.takeString();
  if (string === null) {
    const name = cursor.takeIdentifier();
    if (name === null) {
      cursor.restore(checkpoint);
      return false;
    }
  }

  cursor.skipTrivia();
  cursor.consume("?");
  cursor.skipTrivia();
  const result = cursor.current === ":";
  cursor.restore(checkpoint);
  return result;
}

function atValidationStart(cursor: Cursor): boolean {
  if (!cursor.atKeyword("allow")) {
    return false;
  }

  const checkpoint = cursor.save();
  cursor.consumeKeyword("allow");
  cursor.skipTrivia();
  const result = isIdentifierStart(cursor.current);
  cursor.restore(checkpoint);
  return result;
}

function recoverToColon(cursor: Cursor): void {
  while (!cursor.atEnd) {
    cursor.skipTrivia();

    if (
      cursor.current === ":" ||
      cursor.current === ";" ||
      cursor.current === "}" ||
      cursor.current === "," ||
      cursor.current === ")"
    ) {
      return;
    }

    if (cursor.current === '"' || cursor.current === "'") {
      cursor.takeString();
      continue;
    }

    cursor.advance();
  }
}

function parseListSuffix(cursor: Cursor, base: TypeRef): TypeRef {
  cursor.skipTrivia();

  if (cursor.current !== "[") {
    return base;
  }

  const start = base.span.start;
  cursor.advance();
  cursor.skipTrivia();

  if (cursor.peek() === "]") {
    cursor.advance();
    return { kind: "listType", element: base, span: { start, end: cursor.offset } };
  }

  const digitsStart = cursor.offset;
  let digits = "";

  while (!cursor.atEnd && /[0-9]/.test(cursor.current!)) {
    digits += cursor.current;
    cursor.advance();
  }

  if (digits === "") {
    reportExpected(cursor, ["a list size", "`]`"]);
    recoverToSync(cursor, { topLevelStarts: true });
    cursor.consume("]");

    return errorNode({ start, end: cursor.offset }, ["a list size", "`]`"]);
  }

  if (!cursor.expect("]")) {
    reportExpected(cursor, ["`]`"]);
  }

  const size = Number(digits);

  if (size < 1 || size > 12) {
    cursor.report({
      code: "FW100",
      severity: "error",
      message: DIAGNOSTIC_MESSAGES.listSize(digits),
      span: { start: digitsStart, end: digitsStart + digits.length },
      label: DIAGNOSTIC_LABELS.listSize,
      found: digits,
    });
  }

  return {
    kind: "legacyListType",
    element: base,
    size,
    span: { start, end: cursor.offset },
  };
}

function parseLiteralType(cursor: Cursor): TypeRef | null {
  cursor.skipTrivia();
  const start = cursor.offset;
  const string = cursor.takeString();

  if (string !== null) {
    if (!string.terminated) {
      reportUnterminatedString(cursor, string.span);
    }

    return {
      kind: "literalType",
      value: string.raw,
      literalKind: "string",
      span: string.span,
    };
  }

  if (cursor.consumeKeyword("true")) {
    return {
      kind: "literalType",
      value: "true",
      literalKind: "boolean",
      span: { start, end: cursor.offset },
    };
  }

  if (cursor.consumeKeyword("false")) {
    return {
      kind: "literalType",
      value: "false",
      literalKind: "boolean",
      span: { start, end: cursor.offset },
    };
  }

  const checkpoint = cursor.save();
  cursor.consume("-");
  cursor.skipTrivia();

  let integer = "";
  while (!cursor.atEnd && /[0-9]/.test(cursor.current!)) {
    integer += cursor.current;
    cursor.advance();
  }

  let fraction = "";
  const integerEnd = cursor.offset;
  cursor.skipTrivia();

  if (cursor.current === ".") {
    cursor.advance();
    cursor.skipTrivia();

    if (!cursor.atEnd && /[0-9]/.test(cursor.current!)) {
      while (!cursor.atEnd && /[0-9]/.test(cursor.current!)) {
        fraction += cursor.current;
        cursor.advance();
      }
    } else {
      cursor.restore(integerEnd);
    }
  } else {
    cursor.restore(integerEnd);
  }

  if (integer === "" && fraction === "") {
    cursor.restore(checkpoint);
    return null;
  }

  let value: string;
  if (integer === "") {
    value = `0.${fraction}`;
  } else if (fraction === "") {
    value = integer;
  } else {
    value = `${integer}.${fraction}`;
  }

  return {
    kind: "literalType",
    value,
    literalKind: "number",
    span: { start, end: cursor.offset },
  };
}

function identifier(name: string, start: number, end: number): Identifier {
  return { kind: "ident", name, raw: name, span: { start, end } };
}
