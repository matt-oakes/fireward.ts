import type { File } from "./ast.js";
import type { Diagnostic } from "./diagnostics.js";

/**
 * Semantic validation. Slice 1 is a no-op; the checks land in slice 4.
 */
export function validate(_ast: File): Diagnostic[] {
  return [];
}
