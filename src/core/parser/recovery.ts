import type { ErrorNode } from "../ast.js";
import {
  DIAGNOSTIC_CODES,
  DIAGNOSTIC_HELP,
  DIAGNOSTIC_LABELS,
  DIAGNOSTIC_MESSAGES,
} from "../diagnostics.js";
import type { Span } from "../source.js";
import type { Cursor } from "./cursor.js";

export type RecoveryOptions = {
  /**
   * Also stop at the start of a top-level declaration. Used when recovering
   * from an unclosed nested construct so the file parser can resume at the
   * next `type`, `function`, `match`, or option variable.
   */
  topLevelStarts?: boolean;
};

export function errorNode(span: Span, expected?: string[]): ErrorNode {
  return expected === undefined ? { kind: "error", span } : { kind: "error", span, expected };
}

/**
 * Report a generic syntax error at the current token.
 *
 * One expected alternative stays in the message (`expected X, found Y`); more
 * than one becomes `unexpected Y` plus the structured expected set, matching
 * the diagnostic contract in spec §6.3.
 */
export function reportExpected(cursor: Cursor, expected: string[]): void {
  const found = foundAt(cursor);
  const foundText = quoteFound(found.text);
  const base = {
    code: DIAGNOSTIC_CODES.syntax,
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

export function reportUnterminatedString(cursor: Cursor, span: Span): void {
  cursor.report({
    code: DIAGNOSTIC_CODES.syntax,
    severity: "error",
    message: DIAGNOSTIC_MESSAGES.unterminatedString,
    span,
    label: DIAGNOSTIC_LABELS.unterminatedString,
    help: [...DIAGNOSTIC_HELP.unterminatedString()],
  });
}

/** Describe the token at the cursor without consuming it. */
export function foundAt(cursor: Cursor): { text: string; span: Span } {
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

export function quoteFound(text: string): string {
  return text === "end of input" ? text : `\`${text}\``;
}

/**
 * True when the cursor is on a token that ends a broken construct.
 *
 * The sync set is `;`, `}`, `,`, `)`, `]` (spec §5.2), plus optionally the
 * start of the next top-level declaration.
 */
export function isSyncPoint(cursor: Cursor, options: RecoveryOptions = {}): boolean {
  cursor.skipTrivia();

  if (cursor.atEnd) {
    return true;
  }

  const character = cursor.current;

  if (
    character === ";" ||
    character === "}" ||
    character === "," ||
    character === ")" ||
    character === "]"
  ) {
    return true;
  }

  return options.topLevelStarts === true && isTopLevelStart(cursor);
}

/**
 * Skip to one of `delimiters` without consuming it.
 *
 * Quoted strings are skipped as a unit so a delimiter inside a string does not
 * end recovery early.
 */
export function recoverTo(cursor: Cursor, delimiters: readonly string[]): void {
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

/** Skip to the next sync point without consuming it. */
export function recoverToSync(cursor: Cursor, options: RecoveryOptions = {}): void {
  while (!cursor.atEnd) {
    cursor.skipTrivia();

    if (cursor.atEnd) {
      return;
    }

    if (isSyncPoint(cursor, options)) {
      return;
    }

    const character = cursor.current;

    if (character === '"' || character === "'") {
      cursor.takeString();
      continue;
    }

    cursor.advance();
  }
}

/**
 * True when the cursor is at something that can begin a top-level
 * declaration: `type`, `function`, `match`, or an option variable name
 * followed by `=`.
 */
export function isTopLevelStart(cursor: Cursor): boolean {
  cursor.skipTrivia();

  if (cursor.atKeyword("type") || cursor.atKeyword("function") || cursor.atKeyword("match")) {
    return true;
  }

  return isOptionVarStart(cursor);
}

export function isOptionVarStart(cursor: Cursor): boolean {
  const checkpoint = cursor.save();

  cursor.skipTrivia();

  if (!/[A-Za-z_]/.test(cursor.current ?? "")) {
    cursor.restore(checkpoint);
    return false;
  }

  while (!cursor.atEnd && /[A-Za-z0-9_]/.test(cursor.current!)) {
    cursor.advance();
  }

  cursor.skipTrivia();
  const result = cursor.current === "=";
  cursor.restore(checkpoint);
  return result;
}

export function isIdentifierStart(character: string | undefined): boolean {
  return character !== undefined && /[A-Za-z_$]/.test(character);
}
