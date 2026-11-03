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
  forbiddenSymbol: (symbol: string) => `\`${symbol}\` is not allowed in .ward expressions`,
  unsafeInteger: "integer literal is outside the safe integer range",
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
