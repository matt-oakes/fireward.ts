import type { Span } from "./source.js";

export type Severity = "error" | "warning";

export type DiagnosticCode =
  | "FW100"
  | "FW101"
  | "FW102"
  | "FW201"
  | "FW202"
  | "FW203"
  | "FW204"
  | "FW205"
  | "FW206"
  | "FW207"
  | "FW208"
  | "FW209"
  | "FW301"
  | "FW302"
  | "FW900";

export type Diagnostic = {
  code: string;
  severity: Severity;
  message: string;
  span: Span;
  fileName?: string;
  label?: string;
  context?: string;
  expected?: string[];
  found?: string;
  help?: string[];
};

/** Source-order comparator: diagnostics are rendered in the order they occur. */
export function compareDiagnostics(left: Diagnostic, right: Diagnostic): number {
  return left.span.start - right.span.start;
}

/** A source-ordered copy of `diagnostics`. */
export function sortDiagnostics(diagnostics: readonly Diagnostic[]): Diagnostic[] {
  return [...diagnostics].sort(compareDiagnostics);
}

/** Skeleton of the stable diagnostic code registry. */
export const DIAGNOSTIC_CODES = {
  syntax: "FW100",
  missingColon: "FW101",
  missingEquals: "FW102",
  forbiddenSymbol: "FW201",
  expectedTopLevel: "FW202",
  readWriteTypedPath: "FW203",
  unknownType: "FW204",
  duplicateType: "FW205",
  bannedNumber: "FW206",
  invalidFieldName: "FW207",
  invalidLetName: "FW208",
  unsafeInteger: "FW209",
  legacyList: "FW301",
  legacyConst: "FW302",
  internal: "FW900",
} as const satisfies Record<string, DiagnosticCode>;

/**
 * Message builders for the diagnostics implemented so far.
 *
 * Wording is part of the public diagnostic contract (spec Appendix A), so it
 * lives in one place rather than being scattered through the parser.
 */
export const DIAGNOSTIC_MESSAGES = {
  syntax: (expected: string, found: string) => `expected ${expected}, found ${found}`,
  unexpected: (found: string) => `unexpected ${found}`,
  missingColon: "expected `:` after map key",
  missingFieldColon: "expected `:` after field name",
  missingTypeEquals: "expected `=` after type name",
  expectedTopLevel: "expected a top-level declaration",
  unterminatedString: "unterminated string",
  listSize: (digits: string) => `expected a list size between 1 and 12, found \`${digits}\``,
  forbiddenSymbol: (symbol: string) => `\`${symbol}\` is not allowed in .ward expressions`,
  readWriteTypedPath: (first: string, second: string) =>
    `\`${first}\` and \`${second}\` cannot share one \`allow\` directive on a typed path`,
  unknownType: (name: string) => `unknown type \`${name}\``,
  duplicateType: (name: string) => `type \`${name}\` is declared more than once`,
  bannedNumber: "type `number` is not allowed",
  invalidFieldNameSlash: (name: string) => `field \`${name}\` contains an illegal character \`/\``,
  invalidFieldNamePeriods: (name: string) => `field \`${name}\` cannot consist entirely of periods`,
  invalidFieldNameReserved: (name: string) => `field \`${name}\` cannot match \`__.*__\``,
  invalidLetName: "`let` name must be an identifier",
  unsafeInteger: "integer literal is outside the safe integer range",
  legacyList: (type: string, size: number) => `\`${type}[${size}]\` is deprecated`,
  legacyConst: "`const` is deprecated",
} as const;

/** Labels rendered after the caret. */
export const DIAGNOSTIC_LABELS = {
  unterminatedString: "add a closing quote",
  listSize: "use a size from 1 to 12",
  strictEquality: "use `==` instead",
  readWriteTypedPath: "split into separate directives",
  unknownType: "not declared",
  duplicateType: "duplicate declaration",
  bannedNumber: "use `int` or `float`",
  legacyList: (type: string, size: number) =>
    `use a tuple: \`[${Array.from({ length: size }, () => type).join(", ")}]\``,
  legacyConst: "use `readonly` instead",
} as const;

/** `= help:` lines. Functions keep the dynamic wording in one place. */
export const DIAGNOSTIC_HELP = {
  missingMapKeyColon: () => ['map entries look like `{ "key": value }`'],
  missingFieldColon: () => ["field declarations look like `name: type`"],
  missingTypeEquals: () => ["type declarations look like `type User = { ... }`"],
  expectedTopLevel: () => [
    "top-level declarations are `type`, `function`, `match`, and option variables; the `service cloud.firestore` wrapper is added automatically",
  ],
  unterminatedString: () => [
    "strings are single- or double-quoted and must be closed before end of input",
  ],
  strictEquality: () => [
    "Firestore rules have no strict-equality operator; `==` is the equality test",
  ],
  readWriteTypedPath: () => [
    "write `allow read: ...;` and `allow write: ...;` on separate lines",
    "Fireward adds the path type check to write directives; it can't run on a read (upstream issue #37)",
  ],
  unknownType: (name: string) => `declare it with \`type ${name} = ...\``,
  duplicateType: (fileName: string, line: number, column: number) =>
    `first declared at ${fileName}:${line}:${column}`,
  bannedNumber: () => "`number` is ambiguous; use `int` or `float` explicitly",
  invalidLetName: () => "let bindings look like `let name = expression;`",
  unsafeInteger: () => "JavaScript can represent integers exactly up to 2^53 - 1",
  legacyList: () =>
    "`T[n]` was the old fixed-length list syntax; `T[]` is an unvalidated list, and `[T, T, T]` is a tuple",
  legacyConst: () => "`const` is the legacy spelling of `readonly`",
} as const;

/**
 * An invariant failure inside the compiler. The CLI renders this as FW900 and
 * exits 70. The original error is available as `cause`.
 */
export class InternalCompilerError extends Error {
  override name = "InternalCompilerError";

  constructor(message = "internal compiler error", options?: ErrorOptions) {
    super(message, options);
  }
}
