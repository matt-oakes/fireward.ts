import { describe, expect, it } from "vitest";

import {
  allow,
  binary,
  bool,
  call,
  file,
  functionDef,
  letBinding,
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

describe("top-level grammar", () => {
  it("parses option variables with string and number values", () => {
    expect(stripSpans(parseFile("rules_version = '2';"))).toEqual(
      file([option("rules_version", "'2'", "string")]),
    );
    expect(stripSpans(parseFile("port = 8080"))).toEqual(file([option("port", "8080", "number")]));
  });

  it("treats a keyword followed by = as an option variable", () => {
    expect(stripSpans(parseFile("type = 1"))).toEqual(file([option("type", "1", "number")]));
  });

  it("parses declarations in any order", () => {
    const source = [
      "rules_version = '2'",
      "type A = string",
      "function f() { true }",
      "match /x {}",
    ].join("\n");

    expect(stripSpans(parseFile(source))).toEqual(
      file([
        option("rules_version", "'2'", "string"),
        typeAlias("A", [typeName("string")]),
        functionDef("f", [], [], bool(true)),
        matchDef([pathStatic("x")], null, []),
      ]),
    );
  });

  it("parses a type alias with a semicolon", () => {
    expect(stripSpans(parseFile("type X = string;"))).toEqual(
      file([typeAlias("X", [typeName("string")])]),
    );
  });

  it("ends declaration spans at the last token, not trailing trivia", () => {
    expect(parseFile("type X = string   \n").declarations[0]?.span).toEqual({
      start: 0,
      end: 15,
    });
    expect(parseFile("foo = 'bar'   \n").declarations[0]?.span).toEqual({
      start: 0,
      end: 11,
    });
  });
});

describe("path grammar", () => {
  it("parses static, variable, and wildcard path parts", () => {
    expect(stripSpans(parseFile("match /hello/{pretty}/{world=**} is Rough {}"))).toEqual(
      file([
        matchDef(
          [pathStatic("hello"), pathVariable("pretty"), pathWildcard("world")],
          [typeName("Rough")],
          [],
        ),
      ]),
    );
  });

  it("accepts an omitted leading slash and whitespace around separators", () => {
    expect(stripSpans(parseFile("match a / b {}"))).toEqual(
      file([matchDef([pathStatic("a"), pathStatic("b")], null, [])]),
    );
  });

  it("allows colon and hyphen in static segments after the first character", () => {
    expect(stripSpans(parseFile("match /time-null/foo:bar {}"))).toEqual(
      file([matchDef([pathStatic("time-null"), pathStatic("foo:bar")], null, [])]),
    );
  });

  it("parses a type union after is", () => {
    expect(stripSpans(parseFile("match /x is A | B {}"))).toEqual(
      file([matchDef([pathStatic("x")], [typeName("A"), typeName("B")], [])]),
    );
  });

  it("parses an inline type after is", () => {
    expect(stripSpans(parseFile("match /c/{x} is {test: string} {}"))).toEqual(
      file([
        matchDef(
          [pathStatic("c"), pathVariable("x")],
          [
            {
              kind: "inlineType",
              fields: [
                {
                  kind: "field",
                  name: { kind: "ident", name: "test", raw: "test" },
                  required: true,
                  readonly: false,
                  const: false,
                  types: [typeName("string")],
                },
              ],
              validations: [],
            },
          ],
          [],
        ),
      ]),
    );
  });

  it("parses nested matches", () => {
    expect(stripSpans(parseFile("match /x { match /y {} }"))).toEqual(
      file([matchDef([pathStatic("x")], null, [matchDef([pathStatic("y")], null, [])])]),
    );
  });
});

describe("allow directives", () => {
  it("parses every operation", () => {
    expect(
      stripSpans(
        parseFile("match /x { allow read, get, list, write, create, update, delete: true }"),
      ),
    ).toEqual(
      file([
        matchDef([pathStatic("x")], null, [
          allow(["read", "get", "list", "write", "create", "update", "delete"], bool(true)),
        ]),
      ]),
    );
  });

  it("defaults a missing condition to null", () => {
    expect(stripSpans(parseFile("match /x { allow read }"))).toEqual(
      file([matchDef([pathStatic("x")], null, [allow(["read"])])]),
    );
  });

  it("accepts an optional if before the condition", () => {
    expect(stripSpans(parseFile("match /x { allow read: 1 < 2 }"))).toEqual(
      file([matchDef([pathStatic("x")], null, [allow(["read"], binary("<", num(1), num(2)))])]),
    );
  });

  it("parses conditions with calls and strings", () => {
    expect(
      stripSpans(parseFile("match /f/{x} { allow write: if 1+2==2 && x.match('^he..o'); }")),
    ).toEqual(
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
});

describe("function grammar", () => {
  it("parses parameters and an optional return", () => {
    expect(stripSpans(parseFile("function abc(h) { return x.y || b }"))).toEqual(
      file([functionDef("abc", ["h"], [], binary("||", variable("x.y"), variable("b")))]),
    );
  });

  it("parses let bindings before the body", () => {
    expect(stripSpans(parseFile("function q(a) { let z = 1; let w = 2; return z + w }"))).toEqual(
      file([
        functionDef(
          "q",
          ["a"],
          [letBinding("z", num(1)), letBinding("w", num(2))],
          binary("+", variable("z"), variable("w")),
        ),
      ]),
    );
  });

  it("parses a body without return", () => {
    expect(stripSpans(parseFile("function q(a) { 'p' }"))).toEqual(
      file([functionDef("q", ["a"], [], str("'p'"))]),
    );
  });

  it("parses a function inside a path body", () => {
    expect(stripSpans(parseFile("match /x { function z() { true } }"))).toEqual(
      file([matchDef([pathStatic("x")], null, [functionDef("z", [], [], bool(true))])]),
    );
  });

  it("parses a complex path with nested matches and functions", () => {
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
});
