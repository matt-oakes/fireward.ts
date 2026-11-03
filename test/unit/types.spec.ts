import { describe, expect, it } from "vitest";

import type { TypeAlias } from "../../src/core/ast.js";
import { parse } from "../../src/core/parser/index.js";
import {
  field,
  groupType,
  inlineType,
  legacyListType,
  listType,
  literalType,
  parseFile,
  stripSpans,
  tupleElement,
  tupleType,
  typeName,
  validation,
  binary,
  bool,
  str,
  variable,
} from "../helpers/ast.js";

function parseType(source: string): unknown {
  const ast = parseFile(`type X = ${source}`);
  const declaration = ast.declarations[0];

  expect(declaration?.kind).toBe("typeAlias");
  if (declaration?.kind !== "typeAlias") {
    throw new Error("expected a type alias");
  }

  return stripSpans((declaration as TypeAlias).definition);
}

describe("type grammar", () => {
  it("parses every primitive type name", () => {
    const primitives = [
      "list",
      "string",
      "bool",
      "timestamp",
      "null",
      "int",
      "float",
      "map",
      "any",
      "latlng",
    ];

    for (const primitive of primitives) {
      expect(parseType(primitive)).toEqual([typeName(primitive)]);
    }
  });

  it("parses unions", () => {
    expect(parseType("string | null | int")).toEqual([
      typeName("string"),
      typeName("null"),
      typeName("int"),
    ]);
  });

  it("parses grouped types", () => {
    expect(parseType("(string | null)")).toEqual([
      groupType([typeName("string"), typeName("null")]),
    ]);
  });

  it("parses lists", () => {
    expect(parseType("string[]")).toEqual([listType(typeName("string"))]);
    expect(parseType("[string, int][]")).toEqual([
      listType(tupleType([tupleElement([typeName("string")]), tupleElement([typeName("int")])])),
    ]);
  });

  it("parses legacy fixed-length lists", () => {
    expect(parseType("string[3]")).toEqual([legacyListType(typeName("string"), 3)]);
    expect(parseType("(string | int)[2]")).toEqual([
      legacyListType(groupType([typeName("string"), typeName("int")]), 2),
    ]);
  });

  it("accepts legacy list sizes from 1 to 12", () => {
    expect(parseType("string[1]")).toEqual([legacyListType(typeName("string"), 1)]);
    expect(parseType("string[12]")).toEqual([legacyListType(typeName("string"), 12)]);
  });

  it("reports legacy list sizes outside 1 to 12", () => {
    for (const size of [0, 13]) {
      const { ast, diagnostics } = parse(`type X = string[${size}]`);

      expect(diagnostics).toHaveLength(1);
      expect(diagnostics[0]).toMatchObject({
        code: "FW100",
        message: `expected a list size between 1 and 12, found \`${size}\``,
        label: "use a size from 1 to 12",
        found: String(size),
      });

      const declaration = ast.declarations[0];
      expect(declaration?.kind).toBe("typeAlias");
      if (declaration?.kind === "typeAlias") {
        expect(declaration.definition[0]).toMatchObject({
          kind: "legacyListType",
          size,
        });
      }
    }
  });

  it("parses tuples with optional elements", () => {
    expect(parseType("[string, int?, { a: bool }]")).toEqual([
      tupleType([
        tupleElement([typeName("string")]),
        tupleElement([typeName("int")], false),
        tupleElement([inlineType([field("a", [typeName("bool")])])]),
      ]),
    ]);
  });

  it("parses fields with readonly, const, and optional markers", () => {
    expect(parseType("{ a: string, b?: int, readonly c: bool, d: const float }")).toEqual([
      inlineType([
        field("a", [typeName("string")]),
        field("b", [typeName("int")], { required: false }),
        field("c", [typeName("bool")], { readonly: true }),
        field("d", [typeName("float")], { const: true }),
      ]),
    ]);
  });

  it("parses validations after fields", () => {
    expect(parseType("{ a: string allow create, update: if data.a == 'x' }")).toEqual([
      inlineType(
        [field("a", [typeName("string")])],
        [validation(["create", "update"], binary("==", variable("data.a"), str("'x'")))],
      ),
    ]);
  });

  it("keeps write as written in validation methods", () => {
    expect(parseType("{ allow write: true }")).toEqual([
      inlineType([], [validation(["write"], bool(true))]),
    ]);
  });

  it("parses literal types with upstream normalisation", () => {
    expect(
      parseType("true | false | 'me' | \"you\" | 123 | 3.14 | 3 . 14 | -3 | .5 | - .5 | - 7"),
    ).toEqual([
      literalType("true", "boolean"),
      literalType("false", "boolean"),
      literalType("'me'", "string"),
      literalType('"you"', "string"),
      literalType("123", "number"),
      literalType("3.14", "number"),
      literalType("3.14", "number"),
      literalType("3", "number"),
      literalType("0.5", "number"),
      literalType("0.5", "number"),
      literalType("7", "number"),
    ]);
  });

  it("preserves quoted field names", () => {
    expect(parseType('{ "hello world": string }')).toEqual([
      inlineType([field("hello world", [typeName("string")], { raw: '"hello world"' })]),
    ]);
  });

  it("allows fields named like top-level keywords", () => {
    expect(parseType("{ type: string, function?: int, match: bool }")).toEqual([
      inlineType([
        field("type", [typeName("string")]),
        field("function", [typeName("int")], { required: false }),
        field("match", [typeName("bool")]),
      ]),
    ]);
  });

  it("parses nested inline types", () => {
    expect(parseType("{ a: { b: { c: string } } }")).toEqual([
      inlineType([
        field("a", [inlineType([field("b", [inlineType([field("c", [typeName("string")])])])])]),
      ]),
    ]);
  });

  it("accepts trailing commas after fields and validations", () => {
    expect(parseType("{ a: string, allow create: true, }")).toEqual([
      inlineType([field("a", [typeName("string")])], [validation(["create"], bool(true))]),
    ]);
  });

  it("accepts a semicolon after a type alias", () => {
    expect(parseType("string;")).toEqual([typeName("string")]);
  });

  it("parses number as a type name for the validator to reject", () => {
    expect(parseType("number")).toEqual([typeName("number")]);
  });
});
