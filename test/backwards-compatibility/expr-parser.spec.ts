import { describe, expect, it } from "vitest";

import { parseExpression } from "../../src/core/parser/expressions.js";
import { printExpression } from "../../src/core/printer.js";

/**
 * Ported verbatim from upstream `test/ExprParserSpec.hs` at
 * `ac14c5fa21596a10a15ede30a7b7fb737a4aee8d`.
 *
 * The upstream suite has 44 round-trip assertions (43 unique inputs; the
 * `"111" == "222"` case appears twice). Its five error-position assertions are
 * replaced by `test/unit/expression-diagnostics.spec.ts`, and its placeholder
 * test is skipped.
 */
const roundTrips: Array<[input: string, output: string]> = [
  ["true || false", "true || false"],
  ["1 || 2 && 3", "1 || 2 && 3"],
  ["1==1", "1 == 1"],
  ["1==1 && 2==2", "1 == 1 && 2 == 2"],
  ["(1 + 2 == 4) || 5 || 6", "(1 + 2 == 4) || 5 || 6"],
  [" 1 +(2) + 3", "1 + (2) + 3"],
  ["hello.world == 3", "hello.world == 3"],
  ["f(g(1))", "f(g(1))"],
  ["f(g(1, 2))", "f(g(1, 2))"],
  ["f(g(1 || 2))", "f(g(1 || 2))"],
  ["f(g(a))", "f(g(a))"],
  ["g(a || b)", "g(a || b)"],
  ["f(g(a || a.b.c))", "f(g(a || a.b.c))"],
  ["f(g())", "f(g())"],
  ["!3 || 4", "!3 || 4"],
  ["+3 + +4", "+3 + +4"],
  ["x[4]", "x[4]"],
  ["a.b.c(hello)[a.b || !c.d + 5]", "a.b.c(hello)[a.b || !c.d + 5]"],
  ["x[f + x[4]]", "x[f + x[4]]"],
  ["x[4:7]", "x[4:7]"],
  ["x[f(a.b) : g(p( n + 7))]", "x[f(a.b):g(p(n + 7))]"],
  ["a ? b : c", "a ? b : c"],
  ["a ? b ? c : d : e", "a ? b ? c : d : e"],
  ["a ? b : c ? d : e", "a ? b : c ? d : e"],
  ["a || aa ? b || bb : c || cc", "a || aa ? b || bb : c || cc"],
  ["(/docs)", "(/docs)"],
  ["(/docs/$(abc)/123)", "(/docs/$(abc)/123)"],
  ["(/hello/$(a.world)/1)", "(/hello/$(a.world)/1)"],
  ["[ 1, 2  , 3 ]", "[1, 2, 3]"],
  ["['a', 'b', 'c']", "['a', 'b', 'c']"],
  ["[]", "[]"],
  ["[a ||b, true && f() || 5]", "[a || b, true && f() || 5]"],
  ["'a' + b", "'a' + b"],
  ['hello.map({ "a": 3})', 'hello.map({ "a": 3 })'],
  ['hello.map({ "a": { "bac": a.b.c()} })', 'hello.map({ "a": { "bac": a.b.c() } })'],
  ["hello.map({ a: { bac: a.b.c()} })[123:123]", 'hello.map({ "a": { "bac": a.b.c() } })[123:123]'],
  ["x('ff gg')", "x('ff gg')"],
  ['x("ff gg")', 'x("ff gg")'],
  ['x("ff;gg")', 'x("ff;gg")'],
  ['"111" == "222"', '"111" == "222"'],
  ['x=="123;" && y-3==4 ;', 'x == "123;" && y - 3 == 4'],
  ["exists(/test/$(a)/$(b())/$(b(a)))", "exists(/test/$(a)/$(b())/$(b(a)))"],
  ["data().keys().hasAll(['a', 'b', 'c'])", "data().keys().hasAll(['a', 'b', 'c'])"],
];

describe("ExprParserSpec round-trips", () => {
  for (const [input, output] of roundTrips) {
    it(`prints ${JSON.stringify(input)} as ${JSON.stringify(output)}`, () => {
      const { expr, diagnostics } = parseExpression(input);

      expect(diagnostics).toEqual([]);
      expect(printExpression(expr)).toBe(output);
    });
  }

  it("parses a string equality (duplicate upstream case)", () => {
    const { expr, diagnostics } = parseExpression('"111" == "222"');

    expect(diagnostics).toEqual([]);
    expect(printExpression(expr)).toBe('"111" == "222"');
  });
});

describe("ExprParserSpec AST assertions", () => {
  it("parses an int", () => {
    const { expr, diagnostics } = parseExpression("3;");

    expect(diagnostics).toEqual([]);
    expect(expr).toMatchObject({ kind: "number", value: 3, numberKind: "int" });
  });

  it("parses a float", () => {
    const { expr, diagnostics } = parseExpression("3.0;");

    expect(diagnostics).toEqual([]);
    expect(expr).toMatchObject({ kind: "number", value: 3, numberKind: "float" });
  });
});
