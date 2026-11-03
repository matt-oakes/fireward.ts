import { describe, expect, it } from "vitest";

import { Cursor } from "../../src/core/parser/cursor.js";

describe("Cursor", () => {
  it("tracks absolute UTF-16 offsets and half-open spans", () => {
    const cursor = new Cursor("a😀b");

    expect(cursor.offset).toBe(0);
    expect(cursor.current).toBe("a");

    cursor.advance();
    expect(cursor.offset).toBe(1);
    expect(cursor.current).toBe("\ud83d");

    cursor.advance(2);
    expect(cursor.offset).toBe(3);
    expect(cursor.current).toBe("b");

    const start = cursor.offset;
    cursor.advance();
    expect(cursor.span(start)).toEqual({ start: 3, end: 4 });
  });

  it("maps offsets to 1-based line and column with code-point columns", () => {
    const cursor = new Cursor("a\nbc\r\nd");

    expect(cursor.lineColumnAt(0)).toEqual({ line: 1, column: 1 });
    expect(cursor.lineColumnAt(2)).toEqual({ line: 2, column: 1 });
    expect(cursor.lineColumnAt(3)).toEqual({ line: 2, column: 2 });
    expect(cursor.lineColumnAt(6)).toEqual({ line: 3, column: 1 });

    const emoji = new Cursor("😀x");
    expect(emoji.lineColumnAt(2)).toEqual({ line: 1, column: 2 });
  });

  it("skips whitespace and line comments", () => {
    const cursor = new Cursor(" \t\r\n// comment\n  foo");

    cursor.skipTrivia();

    expect(cursor.offset).toBe(17);
    expect(cursor.current).toBe("f");
  });

  it("accepts a comment at end of input", () => {
    const cursor = new Cursor("// comment");

    cursor.skipTrivia();

    expect(cursor.atEnd).toBe(true);
    expect(cursor.offset).toBe(10);
  });

  it("does not skip block comments", () => {
    const cursor = new Cursor("/* comment */");

    cursor.skipTrivia();

    expect(cursor.current).toBe("/");
  });

  it("records expected tokens at the furthest failure", () => {
    const cursor = new Cursor("abc");

    cursor.recordExpected("`x`");
    cursor.recordExpected("`y`");

    expect(cursor.furthestFailure).toEqual({ offset: 0, expected: ["`x`", "`y`"] });

    cursor.advance(1);
    cursor.recordExpected("`z`");

    expect(cursor.furthestFailure).toEqual({ offset: 1, expected: ["`z`"] });

    cursor.restore(0);
    cursor.recordExpected("`w`");

    expect(cursor.furthestFailure).toEqual({ offset: 1, expected: ["`z`"] });
  });

  it("distinguishes soft failures from hard failures", () => {
    const cursor = new Cursor("abc");

    expect(cursor.softFail("an expression")).toBeNull();
    expect(cursor.diagnostics).toEqual([]);
    expect(cursor.furthestFailure).toEqual({ offset: 0, expected: ["an expression"] });

    cursor.hardFail({
      code: "FW100",
      severity: "error",
      message: "unterminated string",
      span: { start: 0, end: 3 },
    });

    expect(cursor.diagnostics).toHaveLength(1);
    expect(cursor.diagnostics[0]).toMatchObject({ code: "FW100", message: "unterminated string" });
  });

  it("attaches the file name to reported diagnostics", () => {
    const cursor = new Cursor("abc", { fileName: "rules.ward" });

    cursor.hardFail({
      code: "FW100",
      severity: "error",
      message: "boom",
      span: { start: 0, end: 1 },
    });

    expect(cursor.diagnostics[0]?.fileName).toBe("rules.ward");
  });

  it("matches literal tokens and records what it expected", () => {
    const cursor = new Cursor("abc");

    expect(cursor.expect("x")).toBe(false);
    expect(cursor.furthestFailure).toEqual({ offset: 0, expected: ["`x`"] });
    expect(cursor.expect("a")).toBe(true);
    expect(cursor.offset).toBe(1);
  });

  it("requires keyword token boundaries", () => {
    const cursor = new Cursor("trueish true");

    expect(cursor.consumeKeyword("true")).toBe(false);
    expect(cursor.takeIdentifier()).toBe("trueish");
    expect(cursor.consumeKeyword("true")).toBe(true);
    expect(cursor.atEnd).toBe(true);
  });

  it("takes ASCII identifiers only", () => {
    const cursor = new Cursor("héllo");

    expect(cursor.takeIdentifier()).toBe("h");
    expect(cursor.current).toBe("é");
  });

  it("takes number tokens, including spaced floats", () => {
    const spaced = new Cursor("3 . 14");

    expect(spaced.takeNumber()).toEqual({
      raw: "3 . 14",
      normalized: "3.14",
      kind: "float",
      span: { start: 0, end: 6 },
    });
    expect(spaced.atEnd).toBe(true);

    const integer = new Cursor("3 . a");

    expect(integer.takeNumber()).toEqual({
      raw: "3",
      normalized: "3",
      kind: "int",
      span: { start: 0, end: 1 },
    });
    expect(integer.offset).toBe(1);
  });

  it("takes quoted strings and preserves their raw text", () => {
    const cursor = new Cursor("'a\\'b'");

    expect(cursor.takeString()).toEqual({
      raw: "'a\\'b'",
      span: { start: 0, end: 6 },
      terminated: true,
    });
  });

  it("reports an unterminated string token", () => {
    const cursor = new Cursor("'abc");

    expect(cursor.takeString()).toEqual({
      raw: "'abc",
      span: { start: 0, end: 4 },
      terminated: false,
    });
    expect(cursor.atEnd).toBe(true);
  });
});
