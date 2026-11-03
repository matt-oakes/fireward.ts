import { describe, expect, it } from "vitest";

import { SourceFile } from "../../src/core/source.js";

describe("SourceFile", () => {
  it("maps offsets to 1-based line and column", () => {
    const file = new SourceFile("a\nbc\r\nd");

    expect(file.lineColumnAt(0)).toEqual({ line: 1, column: 1 });
    expect(file.lineColumnAt(2)).toEqual({ line: 2, column: 1 });
    expect(file.lineColumnAt(3)).toEqual({ line: 2, column: 2 });
    expect(file.lineColumnAt(6)).toEqual({ line: 3, column: 1 });
  });

  it("counts Unicode code points for columns", () => {
    const file = new SourceFile("😀x");

    expect(file.lineColumnAt(2)).toEqual({ line: 1, column: 2 });
  });

  it("returns line text without line endings", () => {
    const file = new SourceFile("a\r\nb\nc");

    expect(file.lineText(1)).toBe("a");
    expect(file.lineText(2)).toBe("b");
    expect(file.lineText(3)).toBe("c");
  });
});
