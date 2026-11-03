import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { compile } from "../../src/core/compile.js";
import { generateTypeScript, TS_PREAMBLE } from "../../src/core/generate/typescript.js";
import { parse } from "../../src/core/parser/index.js";
import { adaptVendoredSource } from "../e2e/util/rules.js";

/**
 * Ported from upstream `test/TSGeneratorSpec.hs` at
 * `ac14c5fa21596a10a15ede30a7b7fb737a4aee8d`.
 *
 * Upstream's `g` helper parsed and generated without validating, so the
 * goldens use `parse` + `generateTypeScript` rather than the public `compile`
 * (which would reject the deliberately undeclared `Y`/`Z` references). The
 * expected strings use the exported preamble, as upstream imported `stdTypes`.
 *
 * Upstream's `ru` helper trimmed the expected string, so these goldens pin no
 * trailing newline after a final type declaration.
 */

const PREAMBLE = `${TS_PREAMBLE}\n\n`;

function generate(source: string): string {
  const { ast, diagnostics } = parse(source);

  expect(diagnostics).toEqual([]);
  return generateTypeScript(ast);
}

describe("TypeScript Generator", () => {
  it("generates a simple thing", () => {
    expect(generate("type X = Y | {a:int}")).toBe(
      [
        `${PREAMBLE}export type X<Types extends FirewardTypes = FirewardTypes> = Y<Types> | {`,
        "  a: Types['number']",
        "}",
      ].join("\n"),
    );
  });

  it("generates a simple array", () => {
    expect(generate("type X = {a:string[]}")).toBe(
      [
        `${PREAMBLE}export type X<Types extends FirewardTypes = FirewardTypes> = {`,
        "  a: string[]",
        "}",
      ].join("\n"),
    );
  });

  it("generates a 2-tuple array", () => {
    expect(generate("type X = {a:string[2]}")).toBe(
      [
        `${PREAMBLE}export type X<Types extends FirewardTypes = FirewardTypes> = {`,
        "  a: [string?, string?]",
        "}",
      ].join("\n"),
    );
  });

  it("generates a 3-tuple", () => {
    expect(generate("type X = {a: [string, Z, {b: 1}]}")).toBe(
      [
        `${PREAMBLE}export type X<Types extends FirewardTypes = FirewardTypes> = {`,
        "  a: [string, Z<Types>, {\n  b: 1\n}]",
        "}",
      ].join("\n"),
    );
  });

  it("generates a grouped array", () => {
    expect(generate("type X = (string | float)[]")).toBe(
      `${PREAMBLE}export type X<Types extends FirewardTypes = FirewardTypes> = (string | Types['number'])[]`,
    );
  });

  it("generates the any type", () => {
    expect(generate("type X = {a:any}")).toBe(
      `${PREAMBLE}export type X<Types extends FirewardTypes = FirewardTypes> = {\n  a: any\n}`,
    );
  });

  it("eats line comments", () => {
    const source = [
      "type X = { // type X",
      "// a line of comment",
      "  a: string // a is a string",
      "}",
    ].join("\n");

    expect(generate(source)).toBe(
      [
        `${PREAMBLE}export type X<Types extends FirewardTypes = FirewardTypes> = {`,
        "  a: string",
        "}",
      ].join("\n"),
    );
  });

  it("generates a compound thing", () => {
    const source = [
      "type X = Y | {a:int}",
      "type Compound = {",
      "  a: timestamp",
      "  b: {",
      "    ba: int",
      "    bb: {",
      "      bba: string",
      "    }",
      "  }",
      "}",
    ].join("\n");

    expect(generate(source)).toBe(
      [
        `${PREAMBLE}export type X<Types extends FirewardTypes = FirewardTypes> = Y<Types> | {`,
        "  a: Types['number']",
        "}",
        "export type Compound<Types extends FirewardTypes = FirewardTypes> = {",
        "  a: Types['timestamp']",
        "  b: {",
        "    ba: Types['number']",
        "    bb: {",
        "      bba: string",
        "    }",
        "  }",
        "}",
      ].join("\n"),
    );
  });
});

const wardsDirectory = fileURLToPath(new URL("../e2e/wards/", import.meta.url));

const INTEGRATION_WARDS = [
  "arraysAndTuples",
  "const",
  "expressions",
  "logic",
  "optionalTypes",
  "paths",
  "primitiveTypes",
  "simple",
  "validations",
];

describe("integration TypeScript snapshots", () => {
  for (const name of INTEGRATION_WARDS) {
    it(`matches ${name}.ts byte-for-byte`, () => {
      const source = readFileSync(`${wardsDirectory}${name}.ward`, "utf8");
      const expected = readFileSync(`${wardsDirectory}${name}.ts`, "utf8");

      // `arraysAndTuples.ward` contains four typed `allow read, write`
      // directives, which FW203 rejects. The e2e harness compiles the
      // documented derived source; the vendored fixture stays byte-for-byte
      // and the TypeScript output is unaffected (D25).
      const result = compile(adaptVendoredSource(name, source), {
        language: "typescript",
        fileName: `${name}.ward`,
      });

      expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual(
        [],
      );
      expect(result.output).toBe(expected);
    });
  }
});

describe("smoke corpus TypeScript", () => {
  it("compiles to TypeScript with zero diagnostics", () => {
    const source = readFileSync(
      fileURLToPath(new URL("./fixtures/upstream/smoke-test.ward", import.meta.url)),
      "utf8",
    );
    const result = compile(source, { language: "typescript", fileName: "smoke-test.ward" });

    expect(result.diagnostics).toEqual([]);
    expect(result.output).toBeDefined();
    expect(result.output?.startsWith(PREAMBLE)).toBe(true);
  });
});
