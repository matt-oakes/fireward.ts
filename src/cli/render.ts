import type { Diagnostic } from "../core/diagnostics.js";
import { SourceFile } from "../core/source.js";

export type RenderOptions = {
  color?: boolean;
};

export const HELP_TEXT = `fireward [options]

Input:
  -i, --input FILE       read from FILE ("-" for stdin)
  -s, --string STRING    read from STRING
  (default: stdin)

Output:
  -o, --output FILE      write to FILE ("-" for stdout)
  (default: stdout)
  -l, --lang LANG        rules (default) | typescript | ts
      --language LANG    alias for --lang

Other:
  -V, --version          print version
  -h, --help             show help

Exit codes:
  0  success
  1  compile errors
  2  usage or I/O error
  70 internal compiler error

Examples:
  fireward -i rules.ward > firestore.rules
  fireward -i rules.ward --lang=typescript > types.ts
`;

/**
 * Render one diagnostic as a rustc-style frame.
 *
 * Slice 1 handles single-line spans. Multi-line spans, wide characters, and
 * truncation land with the full renderer in slice 7.
 */
export function renderDiagnostic(
  diagnostic: Diagnostic,
  source: string,
  options: RenderOptions = {},
): string {
  const sourceFile = new SourceFile(source);
  const { line, column } = sourceFile.lineColumnAt(diagnostic.span.start);
  const lineText = sourceFile.lineText(line);
  const lineLabel = String(line);
  const prefix = " ".repeat(lineLabel.length + 1);
  const fileName = diagnostic.fileName ?? "<stdin>";
  const header = `${diagnostic.severity}[${diagnostic.code}]: ${diagnostic.message}`;
  const available = Math.max(1, codePointLength(lineText) - (column - 1));
  const width = Math.max(
    1,
    Math.min(codePointLength(source.slice(diagnostic.span.start, diagnostic.span.end)), available),
  );
  const caret = `${" ".repeat(column - 1)}${"^".repeat(width)}${
    diagnostic.label === undefined ? "" : ` ${diagnostic.label}`
  }`;

  const lines = [
    paintHeader(diagnostic.severity, header, options.color === true),
    `${prefix}┌─ ${fileName}:${line}:${column}`,
    `${prefix}│`,
    `${lineLabel} │ ${lineText}`,
    `${prefix}│ ${caret}`,
  ];

  const extras: string[] = [];
  if (diagnostic.context !== undefined) {
    extras.push(`  = note: ${diagnostic.context}`);
  }
  if (diagnostic.expected !== undefined && diagnostic.expected.length > 1) {
    extras.push(`  = expected: ${diagnostic.expected.join(", ")}`);
  }
  if (diagnostic.help !== undefined) {
    for (const help of diagnostic.help) {
      extras.push(`  = help: ${help}`);
    }
  }

  if (extras.length > 0) {
    lines.push(`${prefix}│`, ...extras);
  }

  return lines.join("\n");
}

export function renderSummary(fileName: string, diagnostics: readonly Diagnostic[]): string {
  const errors = diagnostics.filter((diagnostic) => diagnostic.severity === "error").length;
  const warnings = diagnostics.filter((diagnostic) => diagnostic.severity === "warning").length;
  const parts: string[] = [];

  if (errors > 0) {
    parts.push(`${errors} ${errors === 1 ? "error" : "errors"}`);
  }
  if (warnings > 0) {
    parts.push(`${warnings} ${warnings === 1 ? "warning" : "warnings"}`);
  }

  return `error: could not compile \`${fileName}\` (${parts.join(", ")})\nnote: no rules or types were written`;
}

export function renderInternalError(): string {
  return [
    "error[FW900]: internal compiler error",
    "  = help: this is a bug; please report it at https://github.com/matt-oakes/fireward.ts/issues",
  ].join("\n");
}

function paintHeader(severity: Diagnostic["severity"], header: string, color: boolean): string {
  if (!color) {
    return header;
  }

  const code = severity === "error" ? 31 : 33;
  return `\u001b[${code}m${header}\u001b[0m`;
}

function codePointLength(text: string): number {
  return Array.from(text).length;
}
