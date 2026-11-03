import type { File } from "../ast.js";
import type { Diagnostic } from "../diagnostics.js";
import { Cursor } from "./cursor.js";
import { parseFile } from "./rules.js";

export type ParseOptions = {
  fileName?: string;
};

export type ParseResult = {
  ast: File;
  diagnostics: Diagnostic[];
};

/**
 * Parse a `.ward` source file into a spanned AST.
 *
 * The parser never throws for user errors: malformed input produces
 * diagnostics and `error` holes, and recovery lets one run report several
 * independent syntax errors. The AST is returned even when there are errors.
 */
export function parse(source: string, options: ParseOptions = {}): ParseResult {
  const cursor = new Cursor(source, options);
  const declarations = parseFile(cursor);

  return {
    ast: {
      kind: "file",
      declarations,
      span: { start: 0, end: source.length },
    },
    diagnostics: cursor.diagnostics,
  };
}
