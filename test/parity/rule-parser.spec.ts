import { describe, expect, it } from "vitest";

import type { MatchDef, OptionVar, TypeAlias } from "../../src/core/ast.js";
import { parse } from "../../src/core/parser/index.js";
import {
  allow,
  binary,
  bool,
  call,
  field,
  file,
  functionDef,
  inlineType,
  literalType,
  matchDef,
  num,
  option,
  parseFile,
  pathStatic,
  pathVariable,
  pathWildcard,
  str,
  stripSpans,
  typeAlias,
  typeName,
  variable,
} from "../helpers/ast.js";

/**
 * Ported from upstream `test/RuleParserSpec.hs` at
 * `ac14c5fa21596a10a15ede30a7b7fb737a4aee8d`.
 *
 * Upstream compared its own AST and printed-expression strings. The rewrite
 * compares the same declarations in the new AST shapes; expression subtrees
 * are compared structurally instead of as strings. Spans are stripped because
 * they are covered by the unit tests.
 *
 * The upstream error-position assertions are replaced by diagnostics tests at
 * the bottom of this file (positions are the bug the rewrite fixes), and the
 * six `escape` tests target dead code and are skipped.
 */

function firstTypeAlias(source: string): TypeAlias {
  const ast = parseFile(source);
  const declaration = ast.declarations[0];

  expect(declaration?.kind).toBe("typeAlias");
  if (declaration?.kind !== "typeAlias") {
    throw new Error("expected a type alias");
  }
  return declaration;
}

function firstMatch(source: string): MatchDef {
  const ast = parseFile(source);
  const declaration = ast.declarations[0];

  expect(declaration?.kind).toBe("match");
  if (declaration?.kind !== "match") {
    throw new Error("expected a match");
  }
  return declaration;
}

function firstOption(source: string): OptionVar {
  const ast = parseFile(source);
  const declaration = ast.declarations[0];

  expect(declaration?.kind).toBe("option");
  if (declaration?.kind !== "option") {
    throw new Error("expected an option variable");
  }
  return declaration;
}

describe("RuleParserSpec AST translations", () => {
  it("parses a field", () => {
    expect(stripSpans(firstTypeAlias("type X = { zoo: null }").definition)).toEqual([
      inlineType([field("zoo", [typeName("null")])]),
    ]);
  });

  it("parses a type", () => {
    expect(stripSpans(firstTypeAlias("type X = { zoo: null }").definition[0])).toEqual(
      inlineType([field("zoo", [typeName("null")])]),
    );
  });

  it("parses a simple type", () => {
    expect(stripSpans(parseFile("type Hor = { zoo: Null }"))).toEqual(
      file([typeAlias("Hor", [inlineType([field("zoo", [typeName("Null")])])])]),
    );
  });

  it("parses two simple types", () => {
    expect(stripSpans(parseFile("type A = {a:Null}\ntype B = {b:Null}"))).toEqual(
      file([
        typeAlias("A", [inlineType([field("a", [typeName("Null")])])]),
        typeAlias("B", [inlineType([field("b", [typeName("Null")])])]),
      ]),
    );
  });

  it("parses a type with all optional fields", () => {
    expect(stripSpans(firstTypeAlias("type X = { x?: string }").definition)).toEqual([
      inlineType([field("x", [typeName("string")], { required: false })]),
    ]);
  });

  it("parses a pathStatic in pathParts", () => {
    expect(stripSpans(firstMatch("match /hello {}").parts)).toEqual([pathStatic("hello")]);
  });

  it("parses a pathVar in pathParts", () => {
    expect(stripSpans(firstMatch("match /{hello} {}").parts)).toEqual([pathVariable("hello")]);
  });

  it("parses a pathWild in pathParts", () => {
    expect(stripSpans(firstMatch("match /{hello=**} {}").parts)).toEqual([pathWildcard("hello")]);
  });

  it("parses a pathStatic and Var in pathParts", () => {
    expect(stripSpans(firstMatch("match /hello/{world=**} {}").parts)).toEqual([
      pathStatic("hello"),
      pathWildcard("world"),
    ]);
  });

  it("parses a pathStatic, Wild and Var in pathParts", () => {
    expect(stripSpans(firstMatch("match /hello/{pretty}/{world=**} {}").parts)).toEqual([
      pathStatic("hello"),
      pathVariable("pretty"),
      pathWildcard("world"),
    ]);
  });

  it("parses a full path", () => {
    expect(stripSpans(parseFile("match /hello/{pretty}/{world=**} is Rough {\n}"))).toEqual(
      file([
        matchDef(
          [pathStatic("hello"), pathVariable("pretty"), pathWildcard("world")],
          [typeName("Rough")],
          [],
        ),
      ]),
    );
  });

  it("parses a path directive", () => {
    expect(stripSpans(firstMatch("match /x { allow read: if 1<3 && true; }").body)).toEqual([
      allow(["read"], binary("&&", binary("<", num(1), num(3)), bool(true))),
    ]);
  });

  it("parses a path without className", () => {
    const source = ["match /stat/{var}/{wild=**} {", "  allow read: if 1>2 && 3<4;", "}"].join(
      "\n",
    );

    expect(stripSpans(parseFile(source))).toEqual(
      file([
        matchDef([pathStatic("stat"), pathVariable("var"), pathWildcard("wild")], null, [
          allow(["read"], binary("&&", binary(">", num(1), num(2)), binary("<", num(3), num(4)))),
        ]),
      ]),
    );
  });

  it("parses a field and a path", () => {
    const source = [
      "type A = {a: String}",
      "match /stat/{var}/{wild=**} {",
      "  allow read: if 1>2 && 3<4;",
      "}",
    ].join("\n");

    expect(stripSpans(parseFile(source))).toEqual(
      file([
        typeAlias("A", [inlineType([field("a", [typeName("String")])])]),
        matchDef([pathStatic("stat"), pathVariable("var"), pathWildcard("wild")], null, [
          allow(["read"], binary("&&", binary(">", num(1), num(2)), binary("<", num(3), num(4)))),
        ]),
      ]),
    );
  });

  it("parses a one-line path", () => {
    expect(stripSpans(parseFile("match a/{x=**} is X {allow create: if true;}"))).toEqual(
      file([
        matchDef(
          [pathStatic("a"), pathWildcard("x")],
          [typeName("X")],
          [allow(["create"], bool(true))],
        ),
      ]),
    );
  });

  it("allows a semicolon after a type definition", () => {
    expect(stripSpans(parseFile("type X = string;"))).toEqual(
      file([typeAlias("X", [typeName("string")])]),
    );
  });

  it("parses a regex", () => {
    expect(stripSpans(parseFile("match /x/x { allow write: if name.match('test'); }"))).toEqual(
      file([
        matchDef([pathStatic("x"), pathStatic("x")], null, [
          allow(["write"], call("name.match", [str("'test'")])),
        ]),
      ]),
    );
  });

  it("parses a regex call with another condition", () => {
    const source = ["match /f/{x} {", "  allow write: if 1+2==2 && x.match('^he..o'); ", "}"].join(
      "\n",
    );

    expect(stripSpans(parseFile(source))).toEqual(
      file([
        matchDef([pathStatic("f"), pathVariable("x")], null, [
          allow(
            ["write"],
            binary(
              "&&",
              binary("==", binary("+", num(1), num(2)), num(2)),
              call("x.match", [str("'^he..o'")]),
            ),
          ),
        ]),
      ]),
    );
  });

  it("parses a string literal type", () => {
    expect(stripSpans(firstTypeAlias('type X = "abc"').definition)).toEqual([
      literalType('"abc"', "string"),
    ]);
  });

  it("parses a string literal type with semicolons", () => {
    expect(stripSpans(firstTypeAlias('type X = "abc;"').definition)).toEqual([
      literalType('"abc;"', "string"),
    ]);
  });

  it("parses a string literal type with foreign quotes", () => {
    expect(stripSpans(firstTypeAlias('type X = "abc\'"').definition)).toEqual([
      literalType('"abc\'"', "string"),
    ]);
  });

  it("parses a string literal type with an escaped quote", () => {
    expect(stripSpans(firstTypeAlias('type X = "abc\\""').definition)).toEqual([
      literalType('"abc\\""', "string"),
    ]);
  });

  it("allows strings with semicolons in rule conditions", () => {
    expect(stripSpans(parseFile('match /x { allow read: if x=="123;" && y-3==4 ; }'))).toEqual(
      file([
        matchDef([pathStatic("x")], null, [
          allow(
            ["read"],
            binary(
              "&&",
              binary("==", variable("x"), str('"123;"')),
              binary("==", binary("-", variable("y"), num(3)), num(4)),
            ),
          ),
        ]),
      ]),
    );
  });

  it("parses multiple directives without semicolon separators", () => {
    const source = [
      "match /x {",
      "  allow read: true",
      "  function z() { true }",
      "  allow create: false",
      "  match /q {}",
      "}",
    ].join("\n");

    expect(stripSpans(parseFile(source))).toEqual(
      file([
        matchDef([pathStatic("x")], null, [
          allow(["read"], bool(true)),
          functionDef("z", [], [], bool(true)),
          allow(["create"], bool(false)),
          matchDef([pathStatic("q")], null, []),
        ]),
      ]),
    );
  });

  it("parses a one-line function", () => {
    expect(stripSpans(parseFile("function abc(h) { return x.y || b }"))).toEqual(
      file([functionDef("abc", ["h"], [], binary("||", variable("x.y"), variable("b")))]),
    );
  });

  it("parses a multiline function", () => {
    const source = ["function abc(h) { ", "  return x.y || b", "}"].join("\n");

    expect(stripSpans(parseFile(source))).toEqual(
      file([functionDef("abc", ["h"], [], binary("||", variable("x.y"), variable("b")))]),
    );
  });

  it("parses a complex type", () => {
    const source = ["type Zxx = Null | { ", "  one: X,", "  two: {three: Z, four: P|X}", "}"].join(
      "\n",
    );

    expect(stripSpans(parseFile(source))).toEqual(
      file([
        typeAlias("Zxx", [
          typeName("Null"),
          inlineType([
            field("one", [typeName("X")]),
            field("two", [
              inlineType([
                field("three", [typeName("Z")]),
                field("four", [typeName("P"), typeName("X")]),
              ]),
            ]),
          ]),
        ]),
      ]),
    );
  });

  it("parses a function that returns a string", () => {
    expect(stripSpans(parseFile("function q(a) { return 'p' }"))).toEqual(
      file([functionDef("q", ["a"], [], str("'p'"))]),
    );
  });

  it("parses a function, a type, and a path", () => {
    const source = [
      "type Zxx = { ",
      "  one: X,",
      "  two: Y",
      "}",
      "",
      "function abc(h) { ",
      "  return x.y || b",
      "}",
    ].join("\n");

    expect(stripSpans(parseFile(source))).toEqual(
      file([
        typeAlias("Zxx", [
          inlineType([field("one", [typeName("X")]), field("two", [typeName("Y")])]),
        ]),
        functionDef("abc", ["h"], [], binary("||", variable("x.y"), variable("b"))),
      ]),
    );
  });

  it("parses a complex path", () => {
    const source = [
      "match /x is A {",
      "  match /y is B {",
      "    allow read, write: if true;",
      "    allow create, write: if false;",
      "    function qqq(a,b,c) {",
      "      return 123",
      "    }",
      "  }",
      "}",
    ].join("\n");

    expect(stripSpans(parseFile(source))).toEqual(
      file([
        matchDef(
          [pathStatic("x")],
          [typeName("A")],
          [
            matchDef(
              [pathStatic("y")],
              [typeName("B")],
              [
                allow(["read", "write"], bool(true)),
                allow(["create", "write"], bool(false)),
                functionDef("qqq", ["a", "b", "c"], [], num(123)),
              ],
            ),
          ],
        ),
      ]),
    );
  });

  it("parses an option variable", () => {
    expect(stripSpans(firstOption("fff = '2'"))).toEqual(option("fff", "'2'", "string"));
  });
});

describe("RuleParserSpec semantic assertions moved to the validator", () => {
  it("accepts number in a type position for FW206 to reject later", () => {
    expect(stripSpans(firstTypeAlias("type X = {a: number}").definition)).toEqual([
      inlineType([field("a", [typeName("number")])]),
    ]);
  });

  it("accepts quoted field names for FW207 to reject later", () => {
    const names = ["abc/def", ".", "..", "...", "__abc__"];

    for (const name of names) {
      const source = `type X = {"${name}": float}`;
      expect(stripSpans(firstTypeAlias(source).definition)).toEqual([
        inlineType([field(name, [typeName("float")], { raw: `"${name}"` })]),
      ]);
    }
  });

  it("preserves a quoted field name with a dot", () => {
    expect(stripSpans(firstTypeAlias('type X = {"hello.": float}').definition)).toEqual([
      inlineType([field("hello.", [typeName("float")], { raw: '"hello."' })]),
    ]);
  });

  it("preserves a quoted field name with an escaped quote", () => {
    expect(stripSpans(firstTypeAlias('type X = {"hello\\"": float}').definition)).toEqual([
      inlineType([field('hello\\"', [typeName("float")], { raw: '"hello\\""' })]),
    ]);
  });
});

describe("RuleParserSpec error assertions replaced by diagnostics", () => {
  it("fails on just the type keyword", () => {
    const { diagnostics } = parse("type");

    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected a type name, found end of input",
    });
  });

  it("fails when a type definition is missing =", () => {
    const { diagnostics } = parse("type X {}");

    expect(diagnostics[0]).toMatchObject({
      code: "FW102",
      message: "expected `=` after type name",
      found: "{",
    });
  });

  it("fails when there is nothing after the assignment", () => {
    const { diagnostics } = parse("type X =");

    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected a type, found end of input",
    });
  });

  it("fails on a property without a definition", () => {
    const { diagnostics } = parse("type X = {fff}");

    expect(diagnostics[0]).toMatchObject({
      code: "FW101",
      message: "expected `:` after field name",
      found: "}",
    });
  });

  it("fails when a field lacks a type", () => {
    const { diagnostics } = parse("type X = {a: }");

    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected a type, found `}`",
    });
  });

  it("fails when a function is missing a name", () => {
    const { diagnostics } = parse("function (abc) {}");

    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected a function name, found `(`",
    });
  });

  it("fails when a function is missing parameter parens", () => {
    const { diagnostics } = parse("function z {}");

    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected `(`, found `{`",
    });
  });

  it("fails when a function is missing its opening brace", () => {
    const { diagnostics } = parse("function z() }");

    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected `{`, found `}`",
    });
  });

  it("fails when a function is missing its closing brace", () => {
    const { diagnostics } = parse("function z() {");

    expect(
      diagnostics.some((diagnostic) => diagnostic.message === "expected `}`, found end of input"),
    ).toBe(true);
  });

  it("fails when a function body is missing", () => {
    const { diagnostics } = parse("function z() {  \n  }");

    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected an expression, found `}`",
    });
  });

  it("fails when a path has an is but no type", () => {
    const { diagnostics } = parse("match /x is {}");

    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected `{`, found end of input",
    });
  });
});

describe.skip("RuleParserSpec escape tests", () => {
  // The five upstream `escape` helper tests cover Combinators.hs. The rewrite
  // has no combinator library. The two string tests in the same upstream
  // describe are covered by the cursor's quoted-string tests and the
  // expression-parser round-trips; the only escape rule that survives
  // (`\<delim>` inside a quoted string) is covered there too.
  it("escape helper tests are dead code", () => {});
});
