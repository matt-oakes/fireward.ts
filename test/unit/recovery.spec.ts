import { describe, expect, it } from "vitest";

import { parse } from "../../src/core/parser/index.js";

describe("parser recovery", () => {
  it("reports multiple independent syntax errors in one run", () => {
    const source = ["type A = { x: }", "type B = { y: }", "match /z { allow read: if }"].join("\n");

    const { ast, diagnostics } = parse(source);

    expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["FW100", "FW100", "FW100"]);
    expect(diagnostics.map((diagnostic) => diagnostic.found)).toEqual(["}", "}", "}"]);
    expect(ast.declarations.map((declaration) => declaration.kind)).toEqual([
      "typeAlias",
      "typeAlias",
      "match",
    ]);
  });

  it("reports several different syntax errors in one run", () => {
    const { diagnostics } = parse("type A = { x } type B { y: } match /z { allow read: if }");

    expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      "FW101",
      "FW102",
      "FW100",
      "FW100",
    ]);
  });

  it("inserts a hole for leftover top-level input and resumes at the next declaration", () => {
    const { ast, diagnostics } = parse("??? type A = string");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW202",
      message: "expected a top-level declaration",
      span: { start: 0, end: 1 },
      found: "?",
    });

    expect(ast.declarations[0]).toMatchObject({ kind: "error", span: { start: 0 } });
    expect(ast.declarations[1]).toMatchObject({ kind: "typeAlias" });
  });

  it("recovers from a missing closing brace at the next top-level start", () => {
    const { ast, diagnostics } = parse("type A = { x: string type B = string");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected `}`, found `type`",
      span: { start: 21, end: 25 },
      found: "type",
    });

    expect(ast.declarations.map((declaration) => declaration.kind)).toEqual([
      "typeAlias",
      "typeAlias",
    ]);

    const first = ast.declarations[0];
    expect(first?.kind).toBe("typeAlias");
    if (first?.kind === "typeAlias") {
      expect(first.definition[0]).toMatchObject({
        kind: "inlineType",
        fields: [{ kind: "field", name: { name: "x" } }],
      });
    }
  });

  it("recovers from a missing closing brace in a path body at the next top-level start", () => {
    const { ast, diagnostics } = parse("match /x { allow read: true type A = string");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected `}`, found `type`",
      found: "type",
    });

    expect(ast.declarations.map((declaration) => declaration.kind)).toEqual(["match", "typeAlias"]);
  });

  it("syncs at a semicolon inside an inline type", () => {
    const { ast, diagnostics } = parse("type A = { x: string; y: int }");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "unexpected `;`",
      found: ";",
    });

    const declaration = ast.declarations[0];
    expect(declaration?.kind).toBe("typeAlias");
    if (declaration?.kind === "typeAlias") {
      expect(declaration.definition[0]).toMatchObject({
        kind: "inlineType",
        fields: [{ name: { name: "x" } }, { name: { name: "y" } }],
      });
    }
  });

  it("syncs at a comma inside an inline type", () => {
    const { ast, diagnostics } = parse("type A = { x: , y: string }");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected a type, found `,`",
      found: ",",
    });

    const declaration = ast.declarations[0];
    expect(declaration?.kind).toBe("typeAlias");
    if (declaration?.kind === "typeAlias") {
      expect(declaration.definition[0]).toMatchObject({
        kind: "inlineType",
        fields: [{ name: { name: "x" }, types: [{ kind: "error" }] }, { name: { name: "y" } }],
      });
    }
  });

  it("syncs at a closing paren in a grouped type", () => {
    const { ast, diagnostics } = parse("type A = (string | )");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected a type, found `)`",
      found: ")",
    });

    const declaration = ast.declarations[0];
    expect(declaration?.kind).toBe("typeAlias");
    if (declaration?.kind === "typeAlias") {
      expect(declaration.definition[0]).toMatchObject({
        kind: "groupType",
        types: [{ kind: "typeName" }, { kind: "error" }],
      });
    }
  });

  it("syncs at a closing bracket in a tuple", () => {
    const { ast, diagnostics } = parse("type A = [string, ]");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected a tuple element, found `]`",
      found: "]",
    });

    const declaration = ast.declarations[0];
    expect(declaration?.kind).toBe("typeAlias");
    if (declaration?.kind === "typeAlias") {
      expect(declaration.definition[0]).toMatchObject({
        kind: "tupleType",
        elements: [{ kind: "tupleElement" }, { kind: "error" }],
      });
    }
  });

  it("syncs at a closing brace inside a malformed list suffix", () => {
    const { ast, diagnostics } = parse("type A = { x: string[}");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "unexpected `}`",
      found: "}",
    });

    const declaration = ast.declarations[0];
    expect(declaration?.kind).toBe("typeAlias");
    if (declaration?.kind === "typeAlias") {
      expect(declaration.definition[0]).toMatchObject({
        kind: "inlineType",
        fields: [{ name: { name: "x" }, types: [{ kind: "error" }] }],
      });
    }
  });

  it("syncs at a closing brace at end of input", () => {
    const { ast, diagnostics } = parse("type A = { x: string");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected `}`, found end of input",
      found: "end of input",
    });

    const declaration = ast.declarations[0];
    expect(declaration?.kind).toBe("typeAlias");
    if (declaration?.kind === "typeAlias") {
      expect(declaration.definition[0]).toMatchObject({
        kind: "inlineType",
        fields: [{ name: { name: "x" } }],
      });
    }
  });

  it("consumes stray closing sync tokens without looping", () => {
    const inline = parse("type A = { x: string, ) ] }");
    expect(inline.diagnostics.length).toBeGreaterThan(0);
    expect(inline.ast.declarations[0]?.kind).toBe("typeAlias");

    const path = parse("match /x { allow read: true, ) ] }");
    expect(path.diagnostics.length).toBeGreaterThan(0);
    expect(path.ast.declarations[0]?.kind).toBe("match");
  });

  it("does not throw for malformed input", () => {
    const sources = [
      "type",
      "type X =",
      "type X = {",
      "type X = [",
      "type X = (",
      "match",
      "match /x {",
      "function",
      "function f(",
      "function f() {",
      "let",
      "}",
      "]",
      ")",
      ",",
      ";",
      "type X = { a: }",
      "match /x { allow }",
      "???",
    ];

    for (const source of sources) {
      expect(() => parse(source)).not.toThrow();
      expect(parse(source).diagnostics.length).toBeGreaterThan(0);
    }
  });
});
