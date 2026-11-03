import { describe, expect, it } from "vitest";

import { compile } from "../../src/core/compile.js";

const PREAMBLE =
  [
    "export type WardFieldValue = { isEqual: (other: WardFieldValue) => boolean };",
    "export type WardTimestamp = {seconds: number, nanoseconds: number, toDate: ()=>Date, isEqual: (other: WardTimestamp)=>boolean, toMillis: ()=>number, valueOf: ()=>string};",
    "export function isTimestamp(v: any): v is WardTimestamp { return !!v && (typeof v=='object') && !!v.toDate && !!v.toMillis && (typeof v.nanoseconds=='number') && (typeof v.seconds=='number')};",
    "export type WardGeoPoint = { latitude: number, longitude: number, isEqual: (other: WardGeoPoint)=>boolean, toJSON: ()=>{latitude: number, longitude: number} }",
    "export function isGeoPoint(v: any): v is WardGeoPoint {  return !!v && (typeof v=='object') && (typeof v.isEqual=='function')  && (typeof v.latitude=='number') && (typeof v.longitude=='number') };",
    "export type FirewardOutput = /** what you get from DB */ { timestamp: WardTimestamp|null; number: number; };",
    "export type FirewardInput = /** what you send to DB */ { timestamp: WardTimestamp|Date|WardFieldValue; number: number|WardFieldValue; };",
    "export type FirewardTypes = FirewardInput | FirewardOutput;",
  ].join("\n") + "\n\n";

function generate(source: string): string {
  const result = compile(source, { language: "typescript" });

  expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  expect(result.output).toBeDefined();

  return result.output!;
}

describe("TypeScript generator", () => {
  it("emits the upstream preamble byte-for-byte", () => {
    expect(generate("")).toBe(PREAMBLE);
  });

  it("maps every primitive type", () => {
    const source = [
      "type X = {",
      "  i: int",
      "  f: float",
      "  ts: timestamp",
      "  geo: latlng",
      "  b: bool",
      "  m: map",
      "  n: null",
      "  a: any",
      "  s: string",
      "  l: list",
      "}",
    ].join("\n");

    expect(generate(source)).toBe(
      [
        `${PREAMBLE}export type X<Types extends FirewardTypes = FirewardTypes> = {`,
        "  i: Types['number']",
        "  f: Types['number']",
        "  ts: Types['timestamp']",
        "  geo: WardGeoPoint",
        "  b: boolean",
        "  m: Record<string, unknown>",
        "  n: null",
        "  a: any",
        "  s: string",
        "  l: list<Types>",
        "}",
      ].join("\n"),
    );
  });

  it("maps user types, unions, and lists", () => {
    const source = [
      "type Name = { first: string }",
      "type X = { name: Name, names: Name[], maybe: Name | null }",
    ].join("\n");

    expect(generate(source)).toBe(
      [
        `${PREAMBLE}export type Name<Types extends FirewardTypes = FirewardTypes> = {`,
        "  first: string",
        "}",
        "export type X<Types extends FirewardTypes = FirewardTypes> = {",
        "  name: Name<Types>",
        "  names: Name<Types>[]",
        "  maybe: Name<Types> | null",
        "}",
      ].join("\n"),
    );
  });

  it("renders optional fields with a question mark", () => {
    expect(generate("type X = { a?: string, b: int }")).toBe(
      [
        `${PREAMBLE}export type X<Types extends FirewardTypes = FirewardTypes> = {`,
        "  a?: string",
        "  b: Types['number']",
        "}",
      ].join("\n"),
    );
  });

  it("renders tuples, including optional and multi-type elements", () => {
    expect(generate("type X = [string, int?, {a: bool}, (string | int)?]")).toBe(
      `${PREAMBLE}export type X<Types extends FirewardTypes = FirewardTypes> = [string, Types['number']?, {\n  a: boolean\n}, (string | Types['number'])?]`,
    );
  });

  it("desugars legacy fixed-length lists to optional tuple elements", () => {
    expect(generate("type X = string[3]")).toBe(
      `${PREAMBLE}export type X<Types extends FirewardTypes = FirewardTypes> = [string?, string?, string?]`,
    );
  });

  it("renders grouped types with parentheses", () => {
    expect(generate("type X = (string | (int | bool))[]")).toBe(
      `${PREAMBLE}export type X<Types extends FirewardTypes = FirewardTypes> = (string | (Types['number'] | boolean))[]`,
    );
  });

  it("preserves literal types", () => {
    expect(generate("type X = { s: 'me' | \"you\", n: 123 | 3.14, b: false }")).toBe(
      [
        `${PREAMBLE}export type X<Types extends FirewardTypes = FirewardTypes> = {`,
        "  s: 'me' | \"you\"",
        "  n: 123 | 3.14",
        "  b: false",
        "}",
      ].join("\n"),
    );
  });

  it("preserves quoted field names", () => {
    expect(generate('type X = { "hello world": string }')).toBe(
      [
        `${PREAMBLE}export type X<Types extends FirewardTypes = FirewardTypes> = {`,
        '  "hello world": string',
        "}",
      ].join("\n"),
    );
  });

  it("ignores readonly, const, and validations", () => {
    const source = [
      "type X = {",
      "  readonly a: string",
      "  b?: const int",
      "  allow create, update: if data.a == 'x'",
      "}",
    ].join("\n");

    expect(generate(source)).toBe(
      [
        `${PREAMBLE}export type X<Types extends FirewardTypes = FirewardTypes> = {`,
        "  a: string",
        "  b?: Types['number']",
        "}",
      ].join("\n"),
    );
  });

  it("resets inline-type indentation inside tuples and groups", () => {
    expect(generate("type X = { a: [{ b: string }] }")).toBe(
      [
        `${PREAMBLE}export type X<Types extends FirewardTypes = FirewardTypes> = {`,
        "  a: [{",
        "  b: string",
        "}]",
        "}",
      ].join("\n"),
    );

    expect(generate("type Y = { a: ({ b: string } | null) }")).toBe(
      [
        `${PREAMBLE}export type Y<Types extends FirewardTypes = FirewardTypes> = {`,
        "  a: ({",
        "  b: string",
        "} | null)",
        "}",
      ].join("\n"),
    );
  });

  it("prints an empty inline type as a blank block", () => {
    expect(generate("type X = {}")).toBe(
      `${PREAMBLE}export type X<Types extends FirewardTypes = FirewardTypes> = {\n\n}`,
    );
  });

  it("leaves a blank line for each non-type top-level declaration", () => {
    const source = [
      "type A = string",
      "function f() { return 1; }",
      "type B = int",
      "match /x {}",
      "type C = bool",
    ].join("\n");

    expect(generate(source)).toBe(
      [
        `${PREAMBLE}export type A<Types extends FirewardTypes = FirewardTypes> = string`,
        "",
        "export type B<Types extends FirewardTypes = FirewardTypes> = Types['number']",
        "",
        "export type C<Types extends FirewardTypes = FirewardTypes> = boolean",
      ].join("\n"),
    );
  });

  it("emits no trailing newline when the last declaration is a type", () => {
    const output = generate("type A = string");

    expect(output.endsWith("}")).toBe(false);
    expect(output.endsWith("string")).toBe(true);
  });

  it("preserves trailing newlines when non-type declarations follow a type", () => {
    const output = generate(
      ["type A = string", "match /x {}", "function f() { return 1; }"].join("\n"),
    );

    expect(output).toBe(
      `${PREAMBLE}export type A<Types extends FirewardTypes = FirewardTypes> = string\n\n`,
    );
  });

  it("emits one blank line per non-type declaration when there are no types", () => {
    expect(generate("match /x {}")).toBe(PREAMBLE);
    expect(generate("match /x {}\nmatch /y {}")).toBe(`${PREAMBLE}\n`);
  });
});
