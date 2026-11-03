import type { Diagnostic } from "../core/diagnostics.js";

export type RenderOptions = {
  color?: boolean;
};

const MAX_LINE_WIDTH = 120;
const TAB_WIDTH = 4;
const ELLIPSIS = "…";

const ANSI = {
  red: "31",
  yellow: "33",
  cyan: "36",
  dim: "2",
} as const;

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
 * The frame is a pure view over the structured diagnostic: line/column are
 * derived from the absolute span, and the caret uses display width rather than
 * code-unit or code-point counts.
 */
export function renderDiagnostic(
  diagnostic: Diagnostic,
  source: string,
  options: RenderOptions = {},
): string {
  const color = options.color === true;
  const lines = splitLines(source);
  const start = clampOffset(diagnostic.span.start, source.length);
  const end = clampOffset(Math.max(diagnostic.span.end, start), source.length);
  const startLineIndex = lineIndexAt(lines, start);
  const endLineIndex = lineIndexAt(lines, end > start ? end - 1 : start);
  const location = lineColumnAt(lines, start);
  const gutter = String(endLineIndex + 1).length;
  const pad = " ".repeat(gutter + 1);
  const severityColor = diagnostic.severity === "error" ? ANSI.red : ANSI.yellow;
  const fileName = diagnostic.fileName ?? "<stdin>";
  const output: string[] = [];

  output.push(
    paint(
      `${diagnostic.severity}[${diagnostic.code}]: ${diagnostic.message}`,
      severityColor,
      color,
    ),
  );
  output.push(
    `${pad}${paint("┌─", ANSI.dim, color)} ${paint(
      `${fileName}:${location.line}:${location.column}`,
      ANSI.cyan,
      color,
    )}`,
  );
  output.push(`${pad}${paint("│", ANSI.dim, color)}`);

  for (let index = startLineIndex; index <= endLineIndex; index += 1) {
    const line = lines[index];
    if (line === undefined) {
      continue;
    }

    const segmentStart =
      index === startLineIndex ? clampOffset(start - line.start, line.text.length) : 0;
    const segmentEnd =
      index === endLineIndex ? clampOffset(end - line.start, line.text.length) : line.text.length;
    const rendered = renderSourceLine(line.text, segmentStart, Math.max(segmentStart, segmentEnd));
    const lineLabel = String(index + 1).padStart(gutter);
    const label =
      index === endLineIndex && diagnostic.label !== undefined && diagnostic.label.length > 0
        ? ` ${paint(diagnostic.label, severityColor, color)}`
        : "";

    output.push(
      `${paint(lineLabel, ANSI.dim, color)} ${paint("│", ANSI.dim, color)} ${rendered.text}`,
    );
    output.push(
      `${pad}${paint("│", ANSI.dim, color)} ${" ".repeat(rendered.caretStart)}${paint(
        "^".repeat(rendered.caretWidth),
        severityColor,
        color,
      )}${label}`,
    );
  }

  const extras: Array<{ kind: string; text: string }> = [];

  if (diagnostic.context !== undefined && diagnostic.context.length > 0) {
    extras.push({ kind: "note", text: diagnostic.context });
  }

  if (diagnostic.expected !== undefined && diagnostic.expected.length > 1) {
    extras.push({
      kind: "expected",
      text: diagnostic.expected.map(formatExpected).join(", "),
    });
  }

  if (diagnostic.help !== undefined) {
    for (const help of diagnostic.help) {
      extras.push({ kind: "help", text: help });
    }
  }

  if (extras.length > 0) {
    output.push(`${pad}${paint("│", ANSI.dim, color)}`);
    for (const extra of extras) {
      output.push(`${pad}${paint(`= ${extra.kind}:`, ANSI.dim, color)} ${extra.text}`);
    }
  }

  return output.join("\n");
}

/**
 * Render every diagnostic and the run summary, separated by blank lines.
 * Diagnostics are rendered in the order given (the compiler supplies source
 * order); the renderer never reorders or caps them.
 */
export function renderDiagnostics(
  fileName: string,
  diagnostics: readonly Diagnostic[],
  source: string,
  options: RenderOptions = {},
): string {
  if (diagnostics.length === 0) {
    return "";
  }

  const ordered = [...diagnostics].sort((left, right) => left.span.start - right.span.start);
  const frames = ordered.map((diagnostic) =>
    renderDiagnostic(
      diagnostic.fileName === undefined ? { ...diagnostic, fileName } : diagnostic,
      source,
      options,
    ),
  );
  const summary = renderSummary(fileName, ordered, options);

  return summary === "" ? frames.join("\n\n") : `${frames.join("\n\n")}\n\n${summary}`;
}

export function renderSummary(
  fileName: string,
  diagnostics: readonly Diagnostic[],
  options: RenderOptions = {},
): string {
  const color = options.color === true;
  const errors = diagnostics.filter((diagnostic) => diagnostic.severity === "error").length;
  const warnings = diagnostics.filter((diagnostic) => diagnostic.severity === "warning").length;

  if (errors > 0) {
    const parts = [plural(errors, "error")];

    if (warnings > 0) {
      parts.push(plural(warnings, "warning"));
    }

    return [
      paint(`error: could not compile \`${fileName}\` (${parts.join(", ")})`, ANSI.red, color),
      paint("note: no rules or types were written", ANSI.dim, color),
    ].join("\n");
  }

  if (warnings > 0) {
    return paint(
      `warning: \`${fileName}\` compiled with ${plural(warnings, "warning")}`,
      ANSI.yellow,
      color,
    );
  }

  return "";
}

export function renderInternalError(options: RenderOptions = {}): string {
  const color = options.color === true;

  return [
    paint("error[FW900]: internal compiler error", ANSI.red, color),
    `  ${paint("= help:", ANSI.dim, color)} this is a bug; please report it at https://github.com/matt-oakes/fireward.ts/issues`,
  ].join("\n");
}

type SourceLine = {
  start: number;
  end: number;
  text: string;
};

type Cell = {
  start: number;
  end: number;
  text: string;
  width: number;
  column: number;
};

type RenderedSourceLine = {
  text: string;
  caretStart: number;
  caretWidth: number;
};

function splitLines(source: string): SourceLine[] {
  const lines: SourceLine[] = [];
  let start = 0;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];

    if (character !== "\n" && character !== "\r") {
      continue;
    }

    const end = index;

    if (character === "\r" && source[index + 1] === "\n") {
      index += 1;
    }

    lines.push({ start, end, text: source.slice(start, end) });
    start = index + 1;
  }

  lines.push({ start, end: source.length, text: source.slice(start) });

  return lines;
}

function lineIndexAt(lines: readonly SourceLine[], offset: number): number {
  let low = 0;
  let high = lines.length - 1;

  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const line = lines[middle];

    if (line !== undefined && line.start <= offset) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  return low;
}

function lineColumnAt(
  lines: readonly SourceLine[],
  offset: number,
): { line: number; column: number } {
  const index = lineIndexAt(lines, offset);
  const line = lines[index];

  if (line === undefined) {
    return { line: 1, column: 1 };
  }

  const within = clampOffset(offset - line.start, line.text.length);

  return { line: index + 1, column: codePointLength(line.text.slice(0, within)) + 1 };
}

function renderSourceLine(
  text: string,
  segmentStart: number,
  segmentEnd: number,
): RenderedSourceLine {
  const cells = buildCells(text);
  const lastCell = cells[cells.length - 1];
  const totalWidth = lastCell === undefined ? 0 : lastCell.column + lastCell.width;
  const spanStart = columnAt(cells, segmentStart, totalWidth);
  const spanEnd = columnAt(cells, segmentEnd, totalWidth);
  const spanWidth = Math.max(1, spanEnd - spanStart);

  if (totalWidth <= MAX_LINE_WIDTH) {
    return {
      text: cells.map((cell) => cell.text).join(""),
      caretStart: spanStart,
      caretWidth: spanWidth,
    };
  }

  let windowStart = 0;

  if (spanStart > MAX_LINE_WIDTH - 20) {
    windowStart = spanStart - (MAX_LINE_WIDTH - 20);
  }

  let windowEnd = windowStart + MAX_LINE_WIDTH;

  if (windowEnd > totalWidth) {
    windowEnd = totalWidth;
    windowStart = Math.max(0, windowEnd - MAX_LINE_WIDTH);
  }

  const leading = windowStart > 0;
  let trailing = windowEnd < totalWidth;
  const contentStart = windowStart + (leading ? 1 : 0);
  let contentEnd = windowEnd - (trailing ? 1 : 0);

  // A zero-width span at the end of a long line still needs a caret position.
  if (spanStart >= contentEnd) {
    contentEnd = Math.min(totalWidth, spanStart + 1);
    trailing = contentEnd < totalWidth;
  }

  const visible = cells.filter(
    (cell) => cell.column >= contentStart && cell.column + cell.width <= contentEnd,
  );
  const first = visible[0];
  const last = visible[visible.length - 1];
  const visibleStart = first?.column ?? contentStart;
  const visibleEnd = last === undefined ? contentStart : last.column + last.width;
  const body = visible.map((cell) => cell.text).join("");
  const renderedText = `${leading ? ELLIPSIS : ""}${body}${trailing ? ELLIPSIS : ""}`;
  const caretStart = (leading ? 1 : 0) + Math.max(0, spanStart - visibleStart);
  const caretWidth = Math.max(1, Math.min(spanEnd, visibleEnd) - Math.max(spanStart, visibleStart));

  return { text: renderedText, caretStart, caretWidth };
}

function buildCells(text: string): Cell[] {
  const cells: Cell[] = [];
  let column = 0;

  for (let index = 0; index < text.length;) {
    const codePoint = text.codePointAt(index);

    if (codePoint === undefined) {
      break;
    }

    const character = String.fromCodePoint(codePoint);
    const width = characterWidth(codePoint);

    cells.push({
      start: index,
      end: index + character.length,
      text: codePoint === 0x09 ? " ".repeat(TAB_WIDTH) : character,
      width,
      column,
    });

    column += width;
    index += character.length;
  }

  return cells;
}

function columnAt(cells: readonly Cell[], index: number, totalWidth: number): number {
  for (const cell of cells) {
    if (cell.start >= index) {
      return cell.column;
    }

    if (index < cell.end) {
      return cell.column;
    }
  }

  return totalWidth;
}

function characterWidth(codePoint: number): number {
  if (codePoint === 0x09) {
    return TAB_WIDTH;
  }

  if (codePoint < 0x20 || (codePoint >= 0x7f && codePoint < 0xa0)) {
    return 0;
  }

  if (isZeroWidth(codePoint)) {
    return 0;
  }

  if (isWide(codePoint)) {
    return 2;
  }

  return 1;
}

function isZeroWidth(codePoint: number): boolean {
  return (
    (codePoint >= 0x0300 && codePoint <= 0x036f) ||
    (codePoint >= 0x0483 && codePoint <= 0x0489) ||
    (codePoint >= 0x0591 && codePoint <= 0x05bd) ||
    codePoint === 0x05bf ||
    (codePoint >= 0x05c1 && codePoint <= 0x05c2) ||
    (codePoint >= 0x05c4 && codePoint <= 0x05c5) ||
    codePoint === 0x05c7 ||
    (codePoint >= 0x0610 && codePoint <= 0x061a) ||
    (codePoint >= 0x064b && codePoint <= 0x065f) ||
    codePoint === 0x0670 ||
    (codePoint >= 0x06d6 && codePoint <= 0x06ed) ||
    codePoint === 0x0711 ||
    (codePoint >= 0x0730 && codePoint <= 0x074a) ||
    (codePoint >= 0x07a6 && codePoint <= 0x07b0) ||
    (codePoint >= 0x07eb && codePoint <= 0x07f3) ||
    (codePoint >= 0x0816 && codePoint <= 0x082d) ||
    (codePoint >= 0x0859 && codePoint <= 0x085b) ||
    (codePoint >= 0x08d3 && codePoint <= 0x0903) ||
    (codePoint >= 0x093a && codePoint <= 0x094f) ||
    (codePoint >= 0x0951 && codePoint <= 0x0957) ||
    (codePoint >= 0x0962 && codePoint <= 0x0963) ||
    (codePoint >= 0x1160 && codePoint <= 0x11ff) ||
    (codePoint >= 0x1ab0 && codePoint <= 0x1aff) ||
    (codePoint >= 0x1dc0 && codePoint <= 0x1dff) ||
    (codePoint >= 0x200b && codePoint <= 0x200f) ||
    (codePoint >= 0x2060 && codePoint <= 0x2064) ||
    (codePoint >= 0x20d0 && codePoint <= 0x20ff) ||
    (codePoint >= 0xfe00 && codePoint <= 0xfe0f) ||
    (codePoint >= 0xfe20 && codePoint <= 0xfe2f) ||
    codePoint === 0xfeff ||
    (codePoint >= 0xe0100 && codePoint <= 0xe01ef)
  );
}

function isWide(codePoint: number): boolean {
  return (
    (codePoint >= 0x1100 && codePoint <= 0x115f) ||
    (codePoint >= 0x2e80 && codePoint <= 0xa4cf) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7a3) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0xfe10 && codePoint <= 0xfe19) ||
    (codePoint >= 0xfe30 && codePoint <= 0xfe6f) ||
    (codePoint >= 0xff00 && codePoint <= 0xff60) ||
    (codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
    (codePoint >= 0x1f300 && codePoint <= 0x1faff) ||
    (codePoint >= 0x20000 && codePoint <= 0x3fffd)
  );
}

function formatExpected(token: string): string {
  return token.startsWith("`") && token.endsWith("`") ? token : `\`${token}\``;
}

function paint(text: string, colorCode: string, enabled: boolean): string {
  return enabled && text.length > 0 ? `\u001b[${colorCode}m${text}\u001b[0m` : text;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function clampOffset(value: number, maximum: number): number {
  return Math.max(0, Math.min(value, maximum));
}

function codePointLength(text: string): number {
  return Array.from(text).length;
}
