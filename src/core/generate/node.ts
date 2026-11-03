import type { NodeOrError } from "../ast.js";
import { InternalCompilerError } from "../diagnostics.js";

/**
 * Narrow a `NodeOrError` to its node.
 *
 * Generators are never called on an AST with error holes (compile stops on
 * errors), so reaching a hole is an internal invariant failure.
 */
export function expectNode<T extends { kind: string }>(node: NodeOrError<T>): T {
  if (node.kind === "error") {
    throw new InternalCompilerError("cannot generate from an error node");
  }

  return node as T;
}
