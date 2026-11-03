import { describe, expect, it } from "vitest";

import { parse } from "../../src/core/parser/index.js";

describe("file parser diagnostics", () => {
  it("reports leftover input as FW202", () => {
    const { diagnostics } = parse("???");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW202",
      severity: "error",
      message: "expected a top-level declaration",
      span: { start: 0, end: 1 },
      label: "found `?`",
      found: "?",
      help: [
        "top-level declarations are `type`, `function`, `match`, and option variables; the `service cloud.firestore` wrapper is added automatically",
      ],
    });
  });

  it("reports leftover input after a valid declaration", () => {
    const { diagnostics } = parse("type A = string ???");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW202",
      span: { start: 16, end: 17 },
      found: "?",
    });
  });

  it("rejects a semicolon after a function's closing brace", () => {
    const source = "function f() { return true; };";
    const { diagnostics } = parse(source);
    const start = source.lastIndexOf(";");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW202",
      span: { start, end: start + 1 },
      found: ";",
    });
  });

  it("reports a missing colon after a field name as FW101", () => {
    const { diagnostics } = parse("type X = {fff}");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW101",
      severity: "error",
      message: "expected `:` after field name",
      span: { start: 13, end: 14 },
      label: "found `}`",
      found: "}",
      help: ["field declarations look like `name: type`"],
    });
  });

  it("reports FW101 at the token after the field name", () => {
    const { diagnostics } = parse("type X = {a string}");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW101",
      message: "expected `:` after field name",
      span: { start: 12, end: 18 },
      label: "found `string`",
      found: "string",
    });
  });

  it("reports a missing equals after a type name as FW102", () => {
    const { diagnostics } = parse("type User {");

    // The input is also missing its closing brace; FW102 is the first error.
    expect(diagnostics[0]).toMatchObject({
      code: "FW102",
      severity: "error",
      message: "expected `=` after type name",
      span: { start: 10, end: 11 },
      label: "found `{`",
      found: "{",
      help: ["type declarations look like `type User = { ... }`"],
    });
  });

  it("keeps parsing the definition after FW102", () => {
    const { ast, diagnostics } = parse("type User { name: string }");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.code).toBe("FW102");
    expect(ast.declarations[0]).toMatchObject({
      kind: "typeAlias",
      name: { name: "User" },
      definition: [{ kind: "inlineType", fields: [{ name: { name: "name" } }] }],
    });
  });

  it("reports a missing type after =", () => {
    const { diagnostics } = parse("type X =");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected a type, found end of input",
      span: { start: 8, end: 8 },
      found: "end of input",
    });
  });

  it("reports a missing function name", () => {
    const { diagnostics } = parse("function (abc) {}");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected a function name, found `(`",
      span: { start: 9, end: 10 },
      found: "(",
    });
  });

  it("reports a missing function parameter list", () => {
    const { diagnostics } = parse("function z {}");

    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected `(`, found `{`",
      found: "{",
    });
  });

  it("reports a missing function opening brace", () => {
    const { diagnostics } = parse("function z() }");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected `{`, found `}`",
      found: "}",
    });
  });

  it("reports a missing function closing brace", () => {
    const { diagnostics } = parse("function z() { true");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected `}`, found end of input",
      found: "end of input",
    });
  });

  it("reports a missing function body", () => {
    const { diagnostics } = parse("function z() {  \n  }");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected an expression, found `}`",
      found: "}",
    });
  });

  it("reports an is with no body after an inline type", () => {
    const { diagnostics } = parse("match /x is {}");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected `{`, found end of input",
      found: "end of input",
    });
  });

  it("reports a missing allow condition expression", () => {
    const { diagnostics } = parse("match /x { allow read: if }");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected an expression, found `}`",
      found: "}",
    });
  });

  it("reports an invalid allow operation", () => {
    const { diagnostics } = parse("match /x { allow read, : true }");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "unexpected `:`",
      found: ":",
    });
  });

  it("reports a second expression in a function body", () => {
    const { ast, diagnostics } = parse("function f() { 1 2 }");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected `}`, found `2`",
      found: "2",
    });
    expect(ast.declarations[0]).toMatchObject({
      kind: "function",
      body: { kind: "number", value: 1 },
    });
  });

  it("keeps FW201 for forbidden symbols in file expressions", () => {
    const { diagnostics } = parse("match /x { allow read: if a === b }");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW201",
      message: "`===` is not allowed in .ward expressions",
      found: "===",
    });
  });
});
