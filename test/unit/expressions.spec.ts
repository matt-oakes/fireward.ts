import { describe, expect, it } from "vitest";

import type { Expr } from "../../src/core/ast.js";
import { parseExpression } from "../../src/core/parser/expressions.js";

function parse(source: string): Expr {
  const { expr, diagnostics } = parseExpression(source);

  expect(diagnostics).toEqual([]);
  return expr;
}

describe("expression grammar", () => {
  it("parses literals", () => {
    expect(parse("true")).toMatchObject({ kind: "boolean", value: true });
    expect(parse("false")).toMatchObject({ kind: "boolean", value: false });
    expect(parse("null")).toMatchObject({ kind: "null" });
    expect(parse("'a'")).toMatchObject({ kind: "string", raw: "'a'" });
    expect(parse('"a"')).toMatchObject({ kind: "string", raw: '"a"' });
    expect(parse("3")).toMatchObject({ kind: "number", value: 3, numberKind: "int" });
    expect(parse("3.0")).toMatchObject({ kind: "number", value: 3, numberKind: "float" });
  });

  it("parses a list", () => {
    expect(parse("[1, 2, 3]")).toMatchObject({
      kind: "list",
      elements: [
        { kind: "number", value: 1 },
        { kind: "number", value: 2 },
        { kind: "number", value: 3 },
      ],
    });
    expect(parse("[]")).toMatchObject({ kind: "list", elements: [] });
  });

  it("parses a map with raw and quoted keys", () => {
    const expr = parse('{ a: 1, "b c": 2 }');

    expect(expr).toMatchObject({
      kind: "map",
      entries: [
        { kind: "mapEntry", key: { raw: '"a"', quoted: false } },
        { kind: "mapEntry", key: { raw: '"b c"', quoted: true } },
      ],
    });
  });

  it("parses paths with interpolation", () => {
    expect(parse("/docs/$(a.b)/123")).toMatchObject({
      kind: "path",
      parts: [
        { kind: "pathLiteral", text: "docs" },
        { kind: "pathInterpolation", expr: { kind: "var", name: "a.b" } },
        { kind: "pathLiteral", text: "123" },
      ],
    });
  });

  it("allows Unicode letters and digits in path segments but not identifiers", () => {
    expect(parse("/café/123")).toMatchObject({
      kind: "path",
      parts: [
        { kind: "pathLiteral", text: "café" },
        { kind: "pathLiteral", text: "123" },
      ],
    });

    expect(parse("/𐐀")).toMatchObject({
      kind: "path",
      parts: [{ kind: "pathLiteral", text: "𐐀" }],
    });

    const { diagnostics } = parseExpression("héllo");
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.code).toBe("FW100");
  });

  it("parses calls with dotted names", () => {
    expect(parse("f(g(1, 2))")).toMatchObject({
      kind: "call",
      name: "f",
      args: [
        {
          kind: "call",
          name: "g",
          args: [
            { kind: "number", value: 1 },
            { kind: "number", value: 2 },
          ],
        },
      ],
    });
  });

  it("parses variables with dotted names", () => {
    expect(parse("a.b.c")).toMatchObject({ kind: "var", name: "a.b.c" });
  });

  it("preserves explicit groups", () => {
    expect(parse("(1 + 2)")).toMatchObject({
      kind: "group",
      expr: { kind: "binary", op: "+" },
    });
  });

  it("parses unary operators", () => {
    expect(parse("-3.5")).toMatchObject({
      kind: "unary",
      op: "-",
      operand: { kind: "number", value: 3.5, numberKind: "float" },
    });
    expect(parse("+3")).toMatchObject({ kind: "unary", op: "+" });
    expect(parse("!a")).toMatchObject({ kind: "unary", op: "!" });
  });

  it("parses binary operators with Firestore precedence", () => {
    expect(parse("1 + 2 * 3")).toMatchObject({
      kind: "binary",
      op: "+",
      left: { kind: "number", value: 1 },
      right: {
        kind: "binary",
        op: "*",
        left: { kind: "number", value: 2 },
        right: { kind: "number", value: 3 },
      },
    });

    expect(parse("1 * 2 + 3")).toMatchObject({
      kind: "binary",
      op: "+",
      left: { kind: "binary", op: "*" },
      right: { kind: "number", value: 3 },
    });

    expect(parse("a || b && c")).toMatchObject({
      kind: "binary",
      op: "||",
      right: { kind: "binary", op: "&&" },
    });

    expect(parse("a == b && c != d")).toMatchObject({
      kind: "binary",
      op: "&&",
      left: { kind: "binary", op: "==" },
      right: { kind: "binary", op: "!=" },
    });

    expect(parse("a < b is c in d")).toMatchObject({
      kind: "binary",
      op: "in",
      left: {
        kind: "binary",
        op: "is",
        left: { kind: "binary", op: "<" },
        right: { kind: "var", name: "c" },
      },
      right: { kind: "var", name: "d" },
    });
  });

  it("is left-associative", () => {
    expect(parse("1 - 2 - 3")).toMatchObject({
      kind: "binary",
      op: "-",
      left: {
        kind: "binary",
        op: "-",
        left: { kind: "number", value: 1 },
        right: { kind: "number", value: 2 },
      },
      right: { kind: "number", value: 3 },
    });

    expect(parse("a && b && c")).toMatchObject({
      kind: "binary",
      op: "&&",
      left: { kind: "binary", op: "&&" },
      right: { kind: "var", name: "c" },
    });
  });

  it("parses ternaries right-associatively", () => {
    expect(parse("a ? b ? c : d : e")).toMatchObject({
      kind: "ternary",
      cond: { kind: "var", name: "a" },
      then: {
        kind: "ternary",
        cond: { kind: "var", name: "b" },
        then: { kind: "var", name: "c" },
        else: { kind: "var", name: "d" },
      },
      else: { kind: "var", name: "e" },
    });

    expect(parse("a ? b : c ? d : e")).toMatchObject({
      kind: "ternary",
      cond: { kind: "var", name: "a" },
      then: { kind: "var", name: "b" },
      else: {
        kind: "ternary",
        cond: { kind: "var", name: "c" },
        then: { kind: "var", name: "d" },
        else: { kind: "var", name: "e" },
      },
    });
  });

  it("binds unary tighter than ternary", () => {
    expect(parse("!a ? b : c")).toMatchObject({
      kind: "ternary",
      cond: { kind: "unary", op: "!", operand: { kind: "var", name: "a" } },
    });
  });

  it("greedily consumes dotted names", () => {
    expect(parse("a.b")).toMatchObject({ kind: "var", name: "a.b" });
    expect(parse("a.b.c()")).toMatchObject({ kind: "call", name: "a.b.c" });
    expect(parse("a . b")).toMatchObject({ kind: "var", name: "a.b" });
    expect(parse("a . b()")).toMatchObject({ kind: "call", name: "a.b" });
  });

  it("turns a dot after a non-name primary into a dot binary", () => {
    expect(parse("a().b")).toMatchObject({
      kind: "binary",
      op: ".",
      left: { kind: "call", name: "a" },
      right: { kind: "var", name: "b" },
    });

    expect(parse("a.b().c()")).toMatchObject({
      kind: "binary",
      op: ".",
      left: { kind: "call", name: "a.b" },
      right: { kind: "call", name: "c" },
    });

    expect(parse("a().b().c()")).toMatchObject({
      kind: "binary",
      op: ".",
      left: {
        kind: "binary",
        op: ".",
        left: { kind: "call", name: "a" },
        right: { kind: "call", name: "b" },
      },
      right: { kind: "call", name: "c" },
    });

    expect(parse("a . (b)")).toMatchObject({
      kind: "binary",
      op: ".",
      left: { kind: "var", name: "a" },
      right: { kind: "group" },
    });
  });

  it("binds dot tighter than unary", () => {
    expect(parse("-a().b")).toMatchObject({
      kind: "unary",
      op: "-",
      operand: { kind: "binary", op: "." },
    });
  });

  it("parses one postfix index", () => {
    expect(parse("x[4]")).toMatchObject({
      kind: "index",
      object: { kind: "var", name: "x" },
      index: { kind: "number", value: 4 },
      rangeEnd: null,
    });

    expect(parse("x[4:7]")).toMatchObject({
      kind: "index",
      index: { kind: "number", value: 4 },
      rangeEnd: { kind: "number", value: 7 },
    });

    expect(parse("x[f(a.b) : g(p( n + 7))]")).toMatchObject({
      kind: "index",
      index: { kind: "call", name: "f" },
      rangeEnd: { kind: "call", name: "g" },
    });
  });

  it("does not accept chained indexing", () => {
    const { expr, diagnostics } = parseExpression("a[0][1]");

    expect(expr).toMatchObject({ kind: "index", object: { kind: "var", name: "a" } });
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({ code: "FW100", found: "[" });
  });

  it("parses spaced floats and leaves other dotted numbers as dot binaries", () => {
    expect(parse("3 . 14")).toMatchObject({
      kind: "number",
      value: 3.14,
      numberKind: "float",
    });

    expect(parse("3 . a")).toMatchObject({
      kind: "binary",
      op: ".",
      left: { kind: "number", value: 3 },
      right: { kind: "var", name: "a" },
    });
  });

  it("requires keyword token boundaries", () => {
    expect(parse("trueish")).toMatchObject({ kind: "var", name: "trueish" });
    expect(parse("island")).toMatchObject({ kind: "var", name: "island" });
    expect(parse("index")).toMatchObject({ kind: "var", name: "index" });
    expect(parse("a is b")).toMatchObject({ kind: "binary", op: "is" });
    expect(parse("a in b")).toMatchObject({ kind: "binary", op: "in" });

    const { diagnostics } = parseExpression("a isb");
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({ code: "FW100", found: "isb" });
  });

  it("consumes trailing semicolons wherever an expression is parsed", () => {
    expect(parse("3;")).toMatchObject({ kind: "number", value: 3 });
    expect(parse("(a;)")).toMatchObject({ kind: "group", expr: { kind: "var", name: "a" } });
    expect(parse("[a;]")).toMatchObject({
      kind: "list",
      elements: [{ kind: "var", name: "a" }],
    });
    expect(parse("f(a;)")).toMatchObject({
      kind: "call",
      args: [{ kind: "var", name: "a" }],
    });
    expect(parse("x[a;]")).toMatchObject({
      kind: "index",
      index: { kind: "var", name: "a" },
    });
    expect(parse("{ a: b; }")).toMatchObject({
      kind: "map",
      entries: [{ kind: "mapEntry", value: { kind: "var", name: "b" } }],
    });
  });

  it("treats comments as trivia", () => {
    expect(parse("1 // comment\n + 2")).toMatchObject({ kind: "binary", op: "+" });
    expect(parse("1 // trailing")).toMatchObject({ kind: "number", value: 1 });
    expect(parse("// leading\n1")).toMatchObject({ kind: "number", value: 1 });
  });

  it("preserves raw string text including escapes", () => {
    expect(parse("'a\\'b'")).toMatchObject({ kind: "string", raw: "'a\\'b'" });
  });
});
