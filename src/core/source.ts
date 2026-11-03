export type Span = {
  start: number;
  end: number;
};

/**
 * The source text and the offset-to-line/column mapping used by diagnostics.
 *
 * Offsets are absolute UTF-16 code unit offsets. Lines and columns are 1-based
 * and columns count Unicode code points.
 */
export class SourceFile {
  readonly text: string;

  constructor(text: string) {
    this.text = text;
  }

  lineColumnAt(offset: number): { line: number; column: number } {
    const limit = Math.max(0, Math.min(offset, this.text.length));
    let line = 1;
    let column = 1;

    for (let index = 0; index < limit;) {
      const codePoint = this.text.codePointAt(index);
      if (codePoint === undefined) {
        break;
      }

      const width = codePoint > 0xffff ? 2 : 1;

      if (codePoint === 0x0a) {
        line += 1;
        column = 1;
      } else if (codePoint === 0x0d) {
        if (this.text.codePointAt(index + 1) === 0x0a && index + 1 < limit) {
          index += 1;
        }
        line += 1;
        column = 1;
      } else {
        column += 1;
      }

      index += width;
    }

    return { line, column };
  }

  lineText(line: number): string {
    const lines = this.text.split(/\r\n|\r|\n/);
    return lines[line - 1] ?? "";
  }
}
