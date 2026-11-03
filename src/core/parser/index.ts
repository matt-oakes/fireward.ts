import type { File } from "../ast.js";
import type { Diagnostic } from "../diagnostics.js";

export type ParseOptions = {
  fileName?: string;
};

export type ParseResult = {
  ast: File;
  diagnostics: Diagnostic[];
};

/**
 * Parse a `.ward` source file.
 *
 * Slice 1 only recognises an empty file (whitespace and comments are trivia).
 * The full grammar lands in later slices. User errors are reported as
 * diagnostics; this function never throws for malformed input.
 */
export function parse(source: string, options: ParseOptions = {}): ParseResult {
  const diagnostics: Diagnostic[] = [];
  const offset = skipTrivia(source, 0);

  if (offset < source.length) {
    const codePoint = source.codePointAt(offset);
    const found = codePoint === undefined ? "" : String.fromCodePoint(codePoint);

    diagnostics.push({
      code: "FW202",
      severity: "error",
      message: "expected a top-level declaration",
      span: { start: offset, end: offset + found.length },
      ...(options.fileName === undefined ? {} : { fileName: options.fileName }),
      label: `found \`${found}\``,
      found,
      help: [
        "top-level declarations are `type`, `function`, `match`, and option variables; the `service cloud.firestore` wrapper is added automatically",
      ],
    });
  }

  return {
    ast: {
      kind: "file",
      declarations: [],
      span: { start: 0, end: source.length },
    },
    diagnostics,
  };
}

function skipTrivia(source: string, start: number): number {
  let offset = start;

  while (offset < source.length) {
    const character = source[offset];

    if (character === " " || character === "\t" || character === "\r" || character === "\n") {
      offset += 1;
      continue;
    }

    if (character === "/" && source[offset + 1] === "/") {
      offset += 2;
      while (offset < source.length && source[offset] !== "\n") {
        offset += 1;
      }
      continue;
    }

    break;
  }

  return offset;
}
