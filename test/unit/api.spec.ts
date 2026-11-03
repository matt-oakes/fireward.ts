import { describe, expect, it } from "vitest";

import { compile, InternalCompilerError, parse } from "../../src/index.js";
import type { Diagnostic, File, Severity, Span } from "../../src/index.js";

const EMPTY_RULES = [
  "rules_version = '2';",
  "service cloud.firestore {",
  "  match /databases/{database}/documents {",
  "    ",
  "  }",
  "}",
].join("\n");

describe("public API", () => {
  it("parses an empty file to an empty AST", () => {
    const result = parse("");

    expect(result.diagnostics).toEqual([]);
    expect(result.ast.kind).toBe("file");
    expect(result.ast.declarations).toEqual([]);
    expect(result.ast.span).toEqual({ start: 0, end: 0 });
  });

  it("treats whitespace and comments as an empty file", () => {
    const result = parse(" \t\r\n// a comment\n\n");

    expect(result.diagnostics).toEqual([]);
    expect(result.ast.declarations).toEqual([]);
  });

  it("compiles an empty file to the rules wrapper without a trailing newline", () => {
    const result = compile("", { language: "rules" });

    expect(result.diagnostics).toEqual([]);
    expect(result.output).toBe(EMPTY_RULES);
    expect(result.output?.endsWith("\n")).toBe(false);
    expect(result.ast.kind).toBe("file");
  });

  it("compiles an empty file to the TypeScript preamble", () => {
    const result = compile("", { language: "typescript" });

    expect(result.diagnostics).toEqual([]);
    expect(result.output).toContain("export type FirewardTypes = FirewardInput | FirewardOutput;");
    expect(result.output?.endsWith("\n\n")).toBe(true);
  });

  it("returns diagnostics and no output for user errors", () => {
    const result = compile("???", { language: "rules", fileName: "broken.ward" });

    expect(result.ast.kind).toBe("file");
    expect(result.diagnostics).toHaveLength(1);

    const diagnostic = result.diagnostics[0]!;
    expect(diagnostic.code).toBe("FW202");
    expect(diagnostic.severity).toBe("error");
    expect(diagnostic.fileName).toBe("broken.ward");
    expect(diagnostic.span).toEqual({ start: 0, end: 1 });
    expect(result.output).toBeUndefined();
  });

  it("does not throw from parse for user errors", () => {
    expect(() => parse("type X = {")).not.toThrow();

    const result = parse("type X = {");
    expect(result.diagnostics.length).toBeGreaterThan(0);
  });

  it("attaches fileName only when provided", () => {
    expect(parse("???", { fileName: "a.ward" }).diagnostics[0]?.fileName).toBe("a.ward");
    expect(parse("???").diagnostics[0]?.fileName).toBeUndefined();
  });

  it("exports InternalCompilerError carrying the original cause", () => {
    const cause = new Error("boom");
    const error = new InternalCompilerError("internal compiler error", { cause });

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("InternalCompilerError");
    expect(error.cause).toBe(cause);
  });

  it("exports the public types", () => {
    const span: Span = { start: 0, end: 0 };
    const file: File = { kind: "file", declarations: [], span };
    const severity: Severity = "error";
    const diagnostic: Diagnostic = {
      code: "FW202",
      severity,
      message: "expected a top-level declaration",
      span,
    };

    expect(file.kind).toBe("file");
    expect(diagnostic.severity).toBe("error");
  });
});
