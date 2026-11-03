import { describe, expect, it } from "vitest";

import { parseExpression } from "../../src/core/parser/expressions.js";
import { printExpression } from "../../src/core/printer.js";

function print(source: string): string {
  const { expr, diagnostics } = parseExpression(source);

  expect(diagnostics).toEqual([]);
  return printExpression(expr);
}

describe("canonical expression printer", () => {
  it.each([
    ["true", "true"],
    ["false", "false"],
    ["null", "null"],
    ["'a'", "'a'"],
    ['"a"', '"a"'],
    ["a.b", "a.b"],
    ["a().b", "a().b"],
    ["a().b().c()", "a().b().c()"],
    ["f()", "f()"],
    ["f(a, b)", "f(a, b)"],
    ["[]", "[]"],
    ["[ ]", "[]"],
    ["[1, 2, 3]", "[1, 2, 3]"],
    ["{}", "{  }"],
    ["{ a: 1 }", '{ "a": 1 }'],
    ['{ "a b": 1 }', '{ "a b": 1 }'],
    ["(a)", "(a)"],
    ["(1 + 2) * 3", "(1 + 2) * 3"],
    ["1 + 2 * 3", "1 + 2 * 3"],
    ["! a", "!a"],
    ["- 3.5", "-3.5"],
    ["+ 3", "+3"],
    ["x[1]", "x[1]"],
    ["x[1:2]", "x[1:2]"],
    ["/a/$(b)/c", "/a/$(b)/c"],
    ["a ? b : c", "a ? b : c"],
    ["a().b", "a().b"],
  ])("prints %s as %s", (source, expected) => {
    expect(print(source)).toBe(expected);
  });

  it("prints dot binaries without spaces and other binaries with spaces", () => {
    expect(print("a().b + c().d")).toBe("a().b + c().d");
  });

  it("prints nested maps with canonical key quoting and spacing", () => {
    expect(print("hello.map({ a: { bac: a.b.c()} })")).toBe(
      'hello.map({ "a": { "bac": a.b.c() } })',
    );
  });

  it("prints path interpolations without extra spacing", () => {
    expect(print("/test/$(a)/$(b())/$(b(a))")).toBe("/test/$(a)/$(b())/$(b(a))");
  });
});
