import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { compile } from "../../src/core/compile.js";
import { generateRules } from "../../src/core/generate/rules.js";
import { parse } from "../../src/core/parser/index.js";

/**
 * Ported from upstream `test/RuleGeneratorSpec.hs` at
 * `ac14c5fa21596a10a15ede30a7b7fb737a4aee8d`.
 *
 * Upstream's `g` helper called `RuleGenerator.generate False`, which omits the
 * wrapper (option variables still leave blank body lines, as upstream did);
 * `gv` called `generate True`. The rewrite's public `compile` always wraps, so
 * the unwrapped goldens go through the internal
 * `generateRules(ast, { wrap: false })` seam (open question 2).
 *
 * Upstream's second typed-path golden ends with `"}\n"`; the rewrite never
 * emits a trailing newline (spec §4.10), so that golden drops the newline.
 */

function generate(source: string): string {
  const { ast, diagnostics } = parse(source);

  expect(diagnostics).toEqual([]);
  return generateRules(ast, { wrap: false });
}

describe("Rule Generator", () => {
  it("generates a simple path", () => {
    expect(generate("match /x {}")).toBe("match /x {\n  \n}");
  });

  it("generates a simple function", () => {
    expect(generate("function f(a,b,c) { return 123; }")).toBe(
      "function f(a, b, c) {\n  return 123;\n}",
    );
  });

  it("generates a path in path", () => {
    const source = [
      "match /a/{b} {",
      "  match /x/y {",
      "    match /x/y {",
      "    }",
      "  }",
      "}",
    ].join("\n");

    expect(generate(source)).toBe(
      ["match /a/{b} {", "  match /x/y {", "    match /x/y {", "      ", "    }", "  }", "}"].join(
        "\n",
      ),
    );
  });

  it("generates a function in a path", () => {
    const source = ["match a {", "  function x(x) {", "    return 123;", "  }", "}"].join("\n");

    expect(generate(source)).toBe(
      ["match /a {", "  function x(x) {", "    return 123;", "  }", "}"].join("\n"),
    );
  });

  it("generates a function with variables", () => {
    const source = [
      "match a {",
      "  function x(x) {",
      "    let z= 123+ false;",
      "    return z;",
      "  }",
      "}",
    ].join("\n");

    expect(generate(source)).toBe(
      [
        "match /a {",
        "  function x(x) {",
        "    let z = 123 + false;",
        "    return z;",
        "  }",
        "}",
      ].join("\n"),
    );
  });

  it("generates a type for all optional fields", () => {
    const source = ["type Z = {", "  a?: string", "}"].join("\n");

    expect(generate(source)).toBe(
      [
        "function is____Z(data, prev) {",
        "  return data.keys().hasOnly(['a'])",
        "  && (",
        "    !data.keys().hasAny(['a'])",
        "    || data['a'] is string",
        "  );",
        "}",
      ].join("\n"),
    );
  });

  it("generates a type for all optional union fields", () => {
    const source = ["type Z = {", "  a?: int|float", "}"].join("\n");

    expect(generate(source)).toBe(
      [
        "function is____Z(data, prev) {",
        "  return data.keys().hasOnly(['a'])",
        "  && (",
        "    !data.keys().hasAny(['a'])",
        "    || (",
        "      data['a'] is int",
        "      || (data['a'] is float || data['a'] is int)",
        "    )",
        "  );",
        "}",
      ].join("\n"),
    );
  });

  it("generates a readonly type", () => {
    const source = ["type Z = {", "  readonly a: string", "}"].join("\n");

    expect(generate(source)).toBe(
      [
        "function is____Z(data, prev) {",
        "  return data.keys().hasAll(['a'])",
        "  && data.keys().hasOnly(['a'])",
        "  && (!(prev!=null && 'a' in prev) || data['a']==prev['a'] || prev['a'] is map && data['a'] is map && data['a'].diff(prev['a']).changedKeys().size() == 0)",
        "  && data['a'] is string;",
        "}",
      ].join("\n"),
    );
  });

  it("generates a optional const type", () => {
    const source = ["type Z = {", "  a?: const string", "}"].join("\n");

    expect(generate(source)).toBe(
      [
        "function is____Z(data, prev) {",
        "  return data.keys().hasOnly(['a'])",
        "  && (!(prev!=null && 'a' in prev) || data['a']==prev['a'] || prev['a'] is map && data['a'] is map && data['a'].diff(prev['a']).changedKeys().size() == 0)",
        "  && (",
        "    !data.keys().hasAny(['a'])",
        "    || data['a'] is string",
        "  );",
        "}",
      ].join("\n"),
    );
  });

  it("generates a function from a type", () => {
    const source = "type X = Z | ZZ | {a:A, b?:B|BB, c:{ca:int, cb?:string}}";

    expect(generate(source)).toBe(
      [
        "function is____X(data, prev) {",
        "  return is____Z(data, prev!=null ? prev : null)",
        "  || is____ZZ(data, prev!=null ? prev : null)",
        "  || data.keys().hasAll(['a', 'c'])",
        "  && data.keys().hasOnly(['a', 'b', 'c'])",
        "  && is____A(data['a'], prev!=null && 'a' in prev ? prev['a'] : null)",
        "  && (",
        "    !data.keys().hasAny(['b'])",
        "    || (",
        "      is____B(data['b'], prev!=null && 'b' in prev ? prev['b'] : null)",
        "      || is____BB(data['b'], prev!=null && 'b' in prev ? prev['b'] : null)",
        "    )",
        "  )",
        "  && data['c'].keys().hasAll(['ca'])",
        "  && data['c'].keys().hasOnly(['ca', 'cb'])",
        "  && data['c']['ca'] is int",
        "  && (",
        "    !data['c'].keys().hasAny(['cb'])",
        "    || data['c']['cb'] is string",
        "  );",
        "}",
      ].join("\n"),
    );
  });

  it("generates a function with a readonly nested type", () => {
    expect(generate("type X = {a:A, readonly c:{ca:int}}")).toBe(
      [
        "function is____X(data, prev) {",
        "  return data.keys().hasAll(['a', 'c'])",
        "  && data.keys().hasOnly(['a', 'c'])",
        "  && is____A(data['a'], prev!=null && 'a' in prev ? prev['a'] : null)",
        "  && (!(prev!=null && 'c' in prev) || data['c']==prev['c'] || prev['c'] is map && data['c'] is map && data['c'].diff(prev['c']).changedKeys().size() == 0)",
        "  && data['c'].keys().hasAll(['ca'])",
        "  && data['c'].keys().hasOnly(['ca'])",
        "  && data['c']['ca'] is int;",
        "}",
      ].join("\n"),
    );
  });

  it("generates a function with a readonly nested type and allow conditions", () => {
    expect(
      generate("type X = {a:A, readonly c:{ca:int, allow create: true} allow write: true}"),
    ).toBe(
      [
        "function is____X(data, prev) {",
        "  return (",
        "    ( request.method != 'create' || ( true ) )",
        "    && ( request.method != 'update' || ( true ) )",
        "    && ( request.method != 'delete' || ( true ) )",
        "  ) && data.keys().hasAll(['a', 'c'])",
        "  && data.keys().hasOnly(['a', 'c'])",
        "  && is____A(data['a'], prev!=null && 'a' in prev ? prev['a'] : null)",
        "  && (!(prev!=null && 'c' in prev) || data['c']==prev['c'] || prev['c'] is map && data['c'] is map && data['c'].diff(prev['c']).changedKeys().size() == 0)",
        "  && (",
        "    ( request.method != 'create' || ( true ) )",
        "  ) && data['c'].keys().hasAll(['ca'])",
        "  && data['c'].keys().hasOnly(['ca'])",
        "  && data['c']['ca'] is int;",
        "}",
      ].join("\n"),
    );
  });

  it("generates a custom type tuple", () => {
    expect(generate("type X = {y: [Y, Y?]}")).toBe(
      [
        "function is____X(data, prev) {",
        "  return data.keys().hasAll(['y'])",
        "  && data.keys().hasOnly(['y'])",
        "  && ( data['y'] is list && data['y'].size() <= 2 && data['y'].size() >= 1",
        "    && (",
        "      data!=null && 'y' in data && data['y'] is list && data['y'].size() > 0 && is____Y(data['y'][0], prev!=null && 'y' in prev && prev['y'] is list && prev['y'].size() > 0 ? prev['y'][0] : null)",
        "    )",
        "    && (",
        "      !(data!=null && 'y' in data && data['y'] is list && data['y'].size() > 1) ||  data['y'][1] == null  || is____Y(data['y'][1], prev!=null && 'y' in prev && prev['y'] is list && prev['y'].size() > 1 ? prev['y'][1] : null)",
        "    )",
        "  );",
        "}",
      ].join("\n"),
    );
  });

  it("generates a n-tuple check of definite size", () => {
    expect(generate("type X = { x: string[2] }")).toBe(
      [
        "function is____X(data, prev) {",
        "  return data.keys().hasAll(['x'])",
        "  && data.keys().hasOnly(['x'])",
        "  && ( data['x'] is list && data['x'].size() <= 2 && data['x'].size() >= 0",
        "    && (",
        "      !(data!=null && 'x' in data && data['x'] is list && data['x'].size() > 0) ||  data['x'][0] == null  || data['x'][0] is string",
        "    )",
        "    && (",
        "      !(data!=null && 'x' in data && data['x'] is list && data['x'].size() > 1) ||  data['x'][1] == null  || data['x'][1] is string",
        "    )",
        "  );",
        "}",
      ].join("\n"),
    );
  });

  it("creates a correct check for empty type object", () => {
    expect(generate("type X = {}")).toBe(
      ["function is____X(data, prev) {", "  return data.keys().hasOnly([])", "  ;", "}"].join("\n"),
    );
  });

  it("generates a path with a type", () => {
    expect(generate("match x is X {}")).toBe(
      [
        "match /x {",
        "  function is______PathType(data, prev) {",
        "    return is____X(data, prev!=null ? prev : null);",
        "  }",
        "  allow write: if is______PathType(request.resource.data, resource==null ? null : resource.data);",
        "}",
      ].join("\n"),
    );
  });

  it("generates a path with a type and custom write condition", () => {
    // Upstream's golden ends with `"}\n"`; the rewrite never emits a trailing
    // newline (spec §4.10), so the port drops it.
    expect(generate("match x is X { allow create: if true; }")).toBe(
      [
        "match /x {",
        "  function is______PathType(data, prev) {",
        "    return is____X(data, prev!=null ? prev : null);",
        "  }",
        "  allow create: if is______PathType(request.resource.data, resource==null ? null : resource.data) && (true);",
        "}",
      ].join("\n"),
    );
  });

  it("generates validations for types", () => {
    const source = [
      "type X = {",
      "a: string",
      "allow create, delete: if prev['a'] == data['a'] || 1==1",
      "allow update, delete: 2==2 && 3==3",
      "allow write: true",
      "}",
    ].join("\n");

    expect(generate(source)).toBe(
      [
        "function is____X(data, prev) {",
        "  return (",
        "    ( request.method != 'create' || ( prev['a'] == data['a'] || 1 == 1 ) )",
        "    && ( request.method != 'delete' || ( prev['a'] == data['a'] || 1 == 1 ) )",
        "    && ( request.method != 'update' || ( 2 == 2 && 3 == 3 ) )",
        "    && ( request.method != 'delete' || ( 2 == 2 && 3 == 3 ) )",
        "    && ( request.method != 'create' || ( true ) )",
        "    && ( request.method != 'update' || ( true ) )",
        "    && ( request.method != 'delete' || ( true ) )",
        "  ) && data.keys().hasAll(['a'])",
        "  && data.keys().hasOnly(['a'])",
        "  && data['a'] is string;",
        "}",
      ].join("\n"),
    );
  });

  it("indents a complex file", () => {
    const ward = readFileSync(
      fileURLToPath(new URL("./fixtures/upstream/indent.ward", import.meta.url)),
      "utf8",
    );
    const rules = readFileSync(
      fileURLToPath(new URL("./fixtures/upstream/indent.rules", import.meta.url)),
      "utf8",
    );

    expect(generate(ward)).toBe(rules.slice(0, -1));
  });

  it("passes the smoke test", () => {
    const ward = readFileSync(
      fileURLToPath(new URL("./fixtures/upstream/smoke-test.ward", import.meta.url)),
      "utf8",
    );
    const rules = generate(ward);

    expect(rules.length).toBeGreaterThan(0);
    expect(rules.startsWith("function ")).toBe(true);
  });
});

describe("Top Level Variables", () => {
  it("generates rule version 2 if not specified", () => {
    const result = compile("type X = any", { language: "rules" });

    expect(result.diagnostics).toEqual([]);
    expect(result.output).toBe(
      [
        "rules_version = '2';",
        "service cloud.firestore {",
        "  match /databases/{database}/documents {",
        "    function is____X(data, prev) {",
        "      return true;",
        "    }",
        "  }",
        "}",
      ].join("\n"),
    );
  });
});

describe("Literal", () => {
  it("handle a boolean", () => {
    expect(generate("type X = { a: true }")).toBe(
      "function is____X(data, prev) {\n  return data.keys().hasAll(['a'])\n  && data.keys().hasOnly(['a'])\n  && data['a'] == true;\n}",
    );
  });

  it("handle a string", () => {
    expect(generate("type X = { a: 'me' | \"you\" }")).toBe(
      "function is____X(data, prev) {\n  return data.keys().hasAll(['a'])\n  && data.keys().hasOnly(['a'])\n  && (\n    data['a'] == 'me'\n    || data['a'] == \"you\"\n  );\n}",
    );
  });

  it("handle a float", () => {
    expect(generate("type X = { a: 123.3 }")).toBe(
      "function is____X(data, prev) {\n  return data.keys().hasAll(['a'])\n  && data.keys().hasOnly(['a'])\n  && data['a'] == 123.3;\n}",
    );
  });
});

describe("Primitive types", () => {
  it("handles any nested in object", () => {
    expect(generate("type X = { a: any }")).toBe(
      "function is____X(data, prev) {\n  return data.keys().hasAll(['a'])\n  && data.keys().hasOnly(['a'])\n  && true;\n}",
    );
  });

  it("handles any as top-level type", () => {
    expect(generate("type X = any")).toBe("function is____X(data, prev) {\n  return true;\n}");
  });
});

describe("Errors", () => {
  // Replaces upstream's `Left Validation expression must contain at least one
  // request method` assertion (open question 46): the rewrite reports a
  // structured diagnostic instead of a string with an additive position.
  it("reports a validation with no request methods", () => {
    const source = ["type X = {", "a: string,", "allow create: true", "allow: true", "}"].join(
      "\n",
    );
    const { diagnostics } = parse(source);

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      severity: "error",
      message: "unexpected `allow`",
      found: "allow",
      expected: ["`allow`", "`}`"],
    });
  });
});
