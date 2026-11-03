import type { Diagnostic } from "../diagnostics.js";
import { SourceFile, type Span } from "../source.js";

export type CursorOptions = {
  fileName?: string;
};

export type CursorFailure = {
  offset: number;
  expected: string[];
};

export type NumberToken = {
  raw: string;
  normalized: string;
  kind: "int" | "float";
  span: Span;
};

export type StringToken = {
  raw: string;
  span: Span;
  terminated: boolean;
};

const IDENTIFIER_START = /[A-Za-z_$]/;
const IDENTIFIER_CONTINUE = /[A-Za-z0-9_$]/;
const DIGIT = /[0-9]/;

/**
 * A cursor over the raw source text.
 *
 * Offsets are absolute UTF-16 code-unit offsets. Every token helper leaves the
 * cursor on the first code unit after the token, so spans are half-open
 * `[start, end)`. Line/column mapping is delegated to `SourceFile`, which
 * counts Unicode code points for columns.
 *
 * The cursor separates two kinds of failure:
 *
 * - a **soft failure** means "this alternative does not match"; it records the
 *   expected token at the current offset and returns `null`, so the caller can
 *   backtrack and try another alternative;
 * - a **hard failure** is a committed error (an unterminated string, a missing
 *   closing delimiter); it is reported immediately as a diagnostic.
 */
export class Cursor {
  readonly source: string;
  readonly fileName: string | undefined;
  readonly diagnostics: Diagnostic[] = [];
  offset = 0;

  private readonly sourceFile: SourceFile;
  private failure: CursorFailure | null = null;

  constructor(source: string, options: CursorOptions = {}) {
    this.source = source;
    this.fileName = options.fileName;
    this.sourceFile = new SourceFile(source);
  }

  get atEnd(): boolean {
    return this.offset >= this.source.length;
  }

  get current(): string | undefined {
    return this.source[this.offset];
  }

  peek(ahead = 0): string | undefined {
    return this.source[this.offset + ahead];
  }

  startsWith(text: string): boolean {
    return this.source.startsWith(text, this.offset);
  }

  save(): number {
    return this.offset;
  }

  restore(offset: number): void {
    this.offset = Math.max(0, Math.min(offset, this.source.length));
  }

  advance(count = 1): void {
    this.restore(this.offset + count);
  }

  span(start: number, end = this.offset): Span {
    return { start, end };
  }

  lineColumnAt(offset = this.offset): { line: number; column: number } {
    return this.sourceFile.lineColumnAt(offset);
  }

  lineText(line: number): string {
    return this.sourceFile.lineText(line);
  }

  /** Skip spaces, tabs, CR, LF, and `//` line comments. */
  skipTrivia(): void {
    while (!this.atEnd) {
      const character = this.source[this.offset];

      if (character === " " || character === "\t" || character === "\r" || character === "\n") {
        this.offset += 1;
        continue;
      }

      if (character === "/" && this.source[this.offset + 1] === "/") {
        this.offset += 2;
        while (!this.atEnd) {
          const commentCharacter = this.source[this.offset];
          if (commentCharacter === "\n" || commentCharacter === "\r") {
            break;
          }
          this.offset += 1;
        }
        continue;
      }

      break;
    }
  }

  /** Match literal text after trivia without recording an expectation. */
  consume(text: string): boolean {
    this.skipTrivia();
    if (!this.startsWith(text)) {
      return false;
    }
    this.offset += text.length;
    return true;
  }

  /** Match literal text after trivia; record it in the expected set on failure. */
  expect(text: string): boolean {
    this.skipTrivia();
    if (this.startsWith(text)) {
      this.offset += text.length;
      return true;
    }
    this.recordExpected(`\`${text}\``);
    return false;
  }

  /** Match a keyword only when it is followed by a token boundary. */
  consumeKeyword(word: string): boolean {
    this.skipTrivia();
    if (!this.startsWith(word)) {
      return false;
    }
    const next = this.source[this.offset + word.length];
    if (next !== undefined && IDENTIFIER_CONTINUE.test(next)) {
      return false;
    }
    this.offset += word.length;
    return true;
  }

  /** True when a keyword is next and is followed by a token boundary. */
  atKeyword(word: string): boolean {
    this.skipTrivia();
    if (!this.startsWith(word)) {
      return false;
    }
    const next = this.source[this.offset + word.length];
    return next === undefined || !IDENTIFIER_CONTINUE.test(next);
  }

  expectKeyword(word: string): boolean {
    this.skipTrivia();
    if (this.consumeKeyword(word)) {
      return true;
    }
    this.recordExpected(`\`${word}\``);
    return false;
  }

  /** Take an ASCII identifier, or return `null` without consuming input. */
  takeIdentifier(): string | null {
    this.skipTrivia();
    const start = this.offset;

    if (this.atEnd || !IDENTIFIER_START.test(this.source[this.offset]!)) {
      return null;
    }

    this.offset += 1;
    while (!this.atEnd && IDENTIFIER_CONTINUE.test(this.source[this.offset]!)) {
      this.offset += 1;
    }

    return this.source.slice(start, this.offset);
  }

  /**
   * Take an integer or float token. A float is digits, optional trivia, `.`,
   * optional trivia, digits; the trivia is allowed so `3 . 14` is a float
   * literal (spec §4.8). The cursor is restored to the end of the integer when
   * the dot is not followed by a digit, leaving the dot for a `.` binary.
   */
  takeNumber(): NumberToken | null {
    this.skipTrivia();
    const start = this.offset;

    if (this.atEnd || !DIGIT.test(this.source[this.offset]!)) {
      return null;
    }

    let normalized = "";
    while (!this.atEnd && DIGIT.test(this.source[this.offset]!)) {
      normalized += this.source[this.offset];
      this.offset += 1;
    }
    const integerEnd = this.offset;

    this.skipTrivia();
    if (this.source[this.offset] === ".") {
      this.offset += 1;
      this.skipTrivia();

      if (!this.atEnd && DIGIT.test(this.source[this.offset]!)) {
        normalized += ".";
        while (!this.atEnd && DIGIT.test(this.source[this.offset]!)) {
          normalized += this.source[this.offset];
          this.offset += 1;
        }
        return {
          raw: this.source.slice(start, this.offset),
          normalized,
          kind: "float",
          span: { start, end: this.offset },
        };
      }
    }

    this.offset = integerEnd;
    return {
      raw: this.source.slice(start, integerEnd),
      normalized,
      kind: "int",
      span: { start, end: integerEnd },
    };
  }

  /**
   * Take a single- or double-quoted string. Only backslash followed by the
   * opening delimiter is an escape; the raw text, including quotes, is
   * preserved. An unterminated string consumes to end of input and reports
   * `terminated: false`.
   */
  takeString(): StringToken | null {
    this.skipTrivia();
    const start = this.offset;
    const delimiter = this.source[this.offset];

    if (delimiter !== '"' && delimiter !== "'") {
      return null;
    }

    this.offset += 1;
    while (!this.atEnd) {
      const character = this.source[this.offset];

      if (character === delimiter) {
        this.offset += 1;
        return {
          raw: this.source.slice(start, this.offset),
          span: { start, end: this.offset },
          terminated: true,
        };
      }

      if (character === "\\" && this.source[this.offset + 1] === delimiter) {
        this.offset += 2;
        continue;
      }

      this.offset += 1;
    }

    return {
      raw: this.source.slice(start, this.offset),
      span: { start, end: this.offset },
      terminated: false,
    };
  }

  /** Record expected tokens at the current offset, keeping the furthest set. */
  recordExpected(...tokens: string[]): void {
    if (tokens.length === 0) {
      return;
    }

    if (this.failure === null || this.offset > this.failure.offset) {
      this.failure = { offset: this.offset, expected: [...tokens] };
      return;
    }

    if (this.offset === this.failure.offset) {
      for (const token of tokens) {
        if (!this.failure.expected.includes(token)) {
          this.failure.expected.push(token);
        }
      }
    }
  }

  /** A soft failure: record expectations and return `null` for backtracking. */
  softFail(expected?: string | string[]): null {
    if (expected !== undefined) {
      this.recordExpected(...(Array.isArray(expected) ? expected : [expected]));
    }
    return null;
  }

  /** A hard failure: report a committed diagnostic and keep parsing. */
  hardFail(diagnostic: Omit<Diagnostic, "fileName">): void {
    this.report(diagnostic);
  }

  report(diagnostic: Omit<Diagnostic, "fileName">): void {
    this.diagnostics.push(
      this.fileName === undefined ? diagnostic : { ...diagnostic, fileName: this.fileName },
    );
  }

  get furthestFailure(): CursorFailure | null {
    return this.failure === null
      ? null
      : { offset: this.failure.offset, expected: [...this.failure.expected] };
  }

  resetFailure(): void {
    this.failure = null;
  }
}
