import { describe, expect, it } from "vitest";

import { compile } from "../../src/core/compile.js";
import { generateRules } from "../../src/core/generate/rules.js";
import { parse } from "../../src/core/parser/index.js";

/**
 * Unit coverage for the rules generator's quirks and primitive mappings.
 *
 * The exact upstream goldens live in `test/backwards-compatibility/rule-generator.spec.ts`;
 * these tests pin behaviour the upstream suite does not cover: the wrapper's
 * option variables, the no-trailing-newline invariant, grouped types, `null`,
 * and every primitive mapping.
 */

function generate(
  source: string,
  options: Parameters<typeof generateRules>[1] = { wrap: false },
): string {
  const { ast, diagnostics } = parse(source);

  expect(diagnostics).toEqual([]);
  return generateRules(ast, options);
}

function compileRules(source: string): string {
  const result = compile(source, { language: "rules" });

  expect(result.diagnostics).toEqual([]);
  expect(result.output).toBeDefined();
  return result.output!;
}

describe("rules wrapper", () => {
  it("always emits rules_version first, then user options in source order", () => {
    const source = [
      "port = 8080",
      "rules_version = '3'",
      "host = 'localhost';",
      "type X = any",
    ].join("\n");

    expect(compileRules(source)).toBe(
      [
        "rules_version = '2';",
        "port = 8080;",
        "host = 'localhost';",
        "service cloud.firestore {",
        "  match /databases/{database}/documents {",
        "    ",
        "    ",
        "    ",
        "    function is____X(data, prev) {",
        "      return true;",
        "    }",
        "  }",
        "}",
      ].join("\n"),
    );
  });

  it("emits a blank body line for each option variable", () => {
    expect(compileRules("port = 8080\ntype X = any")).toBe(
      [
        "rules_version = '2';",
        "port = 8080;",
        "service cloud.firestore {",
        "  match /databases/{database}/documents {",
        "    ",
        "    function is____X(data, prev) {",
        "      return true;",
        "    }",
        "  }",
        "}",
      ].join("\n"),
    );
  });

  it("emits an indented blank line for an empty body", () => {
    expect(compileRules("")).toBe(
      [
        "rules_version = '2';",
        "service cloud.firestore {",
        "  match /databases/{database}/documents {",
        "    ",
        "  }",
        "}",
      ].join("\n"),
    );
  });

  it("omits the wrapper through the internal seam", () => {
    expect(generate("type X = any", { wrap: false })).toBe(
      "function is____X(data, prev) {\n  return true;\n}",
    );
  });

  it("keeps upstream's blank line for an option variable in unwrapped output", () => {
    expect(generate("port = 8080\ntype X = any", { wrap: false })).toBe(
      "\nfunction is____X(data, prev) {\n  return true;\n}",
    );
  });

  it("defaults to wrapped output", () => {
    const { ast } = parse("type X = any");

    expect(generateRules(ast)).toBe(generateRules(ast, { wrap: true }));
    expect(generateRules(ast).startsWith("rules_version = '2';")).toBe(true);
  });
});

describe("no trailing newline", () => {
  const sources = [
    "",
    "type X = any",
    "type X = {}",
    "type X = { a: string }",
    "match /x {}",
    "match /x { allow read: true }",
    "function f() { true }",
    "port = 8080",
    "port = 8080\ntype X = any",
  ];

  for (const source of sources) {
    it(`ends without a newline for ${JSON.stringify(source)}`, () => {
      expect(compileRules(source).endsWith("\n")).toBe(false);
    });
  }

  it("ends without a newline in unwrapped output", () => {
    expect(generate("type X = { a: string }", { wrap: false }).endsWith("\n")).toBe(false);
  });
});

describe("primitive mappings", () => {
  const cases: Array<[string, string]> = [
    ["int", "data['a'] is int"],
    ["string", "data['a'] is string"],
    ["bool", "data['a'] is bool"],
    ["timestamp", "data['a'] is timestamp"],
    ["map", "data['a'] is map"],
    ["latlng", "data['a'] is latlng"],
    ["list", "data['a'] is list"],
    ["float", "(data['a'] is float || data['a'] is int)"],
    ["null", "data['a'] == null"],
    ["any", "true"],
  ];

  for (const [type, check] of cases) {
    it(`maps ${type}`, () => {
      expect(generate(`type X = { a: ${type} }`)).toContain(`\n  && ${check};`);
    });
  }

  it("maps a primitive at the top level", () => {
    expect(generate("type X = int")).toBe(
      "function is____X(data, prev) {\n  return data is int;\n}",
    );
  });

  it("does not leave a trailing space after null", () => {
    expect(generate("type X = { a: null }")).toContain("&& data['a'] == null;");
  });
});

describe("type checks", () => {
  it("closes a grouped type", () => {
    expect(generate("type X = (int | string)")).toBe(
      [
        "function is____X(data, prev) {",
        "  return (",
        "    (",
        "      data is int",
        "      || data is string",
        "    )",
        "  );",
        "}",
      ].join("\n"),
    );
  });

  it("closes a grouped type with one member", () => {
    expect(generate("type X = (int)")).toBe(
      ["function is____X(data, prev) {", "  return (", "    data is int", "  );", "}"].join("\n"),
    );
  });

  it("generates a recursive type reference", () => {
    expect(generate("type X = { next?: X }")).toContain(
      "is____X(data['next'], prev!=null && 'next' in prev ? prev['next'] : null)",
    );
  });

  it("uses a quoted field name unchanged in the prev key test", () => {
    const output = generate('type A = any\ntype B = { "a": A }');

    expect(output).toContain('is____A(data["a"], prev!=null && "a" in prev ? prev["a"] : null)');
    expect(output).not.toContain(`'"a"' in prev`);
  });

  it("uses a quoted field name unchanged in the readonly check", () => {
    const output = generate('type X = { readonly "a": string }');

    expect(output).toContain('prev!=null && "a" in prev');
    expect(output).toContain('data["a"]==prev["a"]');
    expect(output).not.toContain(`'"a"' in prev`);
  });

  it("uses a quoted field name unchanged in the const check", () => {
    const output = generate('type X = { "a": const string }');

    expect(output).toContain('prev!=null && "a" in prev');
    expect(output).toContain('data["a"]==prev["a"]');
    expect(output).not.toContain(`'"a"' in prev`);
  });

  it("checks nested inline types", () => {
    const output = generate("type X = { a: { b: string } }");

    expect(output).toContain("data['a'].keys().hasAll(['b'])");
    expect(output).toContain("data['a'].keys().hasOnly(['b'])");
    expect(output).toContain("data['a']['b'] is string");
  });

  it("checks a list type without checking its element", () => {
    expect(generate("type X = { a: string[] }")).toContain("&& data['a'] is list;");
  });

  it("computes a tuple minimum from the last required element", () => {
    expect(generate("type X = { t: [string?, int] }")).toContain(
      "data['t'].size() <= 2 && data['t'].size() >= 2",
    );
    expect(generate("type X = { t: [string?, int?] }")).toContain(
      "data['t'].size() <= 2 && data['t'].size() >= 0",
    );
  });

  it("keeps a single required field's check inline", () => {
    expect(generate("type X = { a: string }")).toBe(
      [
        "function is____X(data, prev) {",
        "  return data.keys().hasAll(['a'])",
        "  && data.keys().hasOnly(['a'])",
        "  && data['a'] is string;",
        "}",
      ].join("\n"),
    );
  });

  it("omits hasAll when every field is optional", () => {
    expect(generate("type X = { a?: string, b?: int }")).toContain(
      "return data.keys().hasOnly(['a', 'b'])",
    );
  });

  it("expands write in validations in place and keeps duplicates", () => {
    const output = generate("type X = { a: string allow create, write, delete: true }");

    expect(output).toContain(
      [
        "  return (",
        "    ( request.method != 'create' || ( true ) )",
        "    && ( request.method != 'create' || ( true ) )",
        "    && ( request.method != 'update' || ( true ) )",
        "    && ( request.method != 'delete' || ( true ) )",
        "    && ( request.method != 'delete' || ( true ) )",
        "  ) && data.keys().hasAll(['a'])",
      ].join("\n"),
    );
  });
});

describe("typed paths", () => {
  const pathTypeCheck =
    "is______PathType(request.resource.data, resource==null ? null : resource.data)";

  it("augments write, create, and update directives in front of the condition", () => {
    const source = [
      "match /x is X {",
      "  allow write: if true;",
      "  allow create: if 1 == 1;",
      "  allow update: if false;",
      "}",
    ].join("\n");

    expect(generate(source)).toBe(
      [
        "match /x {",
        "  function is______PathType(data, prev) {",
        "    return is____X(data, prev!=null ? prev : null);",
        "  }",
        `  allow write: if ${pathTypeCheck} && (true);`,
        `  allow create: if ${pathTypeCheck} && (1 == 1);`,
        `  allow update: if ${pathTypeCheck} && (false);`,
        "}",
      ].join("\n"),
    );
  });

  it("emits the path type function but leaves a read-only body unchanged", () => {
    expect(generate("match /x is X { allow read: if true; }")).toBe(
      [
        "match /x {",
        "  function is______PathType(data, prev) {",
        "    return is____X(data, prev!=null ? prev : null);",
        "  }",
        "  allow read: if true;",
        "}",
      ].join("\n"),
    );
  });

  it("does not augment a delete-only directive", () => {
    expect(generate("match /x is X { allow delete: if true; }")).toBe(
      [
        "match /x {",
        "  function is______PathType(data, prev) {",
        "    return is____X(data, prev!=null ? prev : null);",
        "  }",
        "  allow delete: if true;",
        "}",
      ].join("\n"),
    );
  });

  it("augments a directive that combines a write-ish op with delete", () => {
    expect(generate("match /x is X { allow write, delete: if true; }")).toBe(
      [
        "match /x {",
        "  function is______PathType(data, prev) {",
        "    return is____X(data, prev!=null ? prev : null);",
        "  }",
        `  allow write, delete: if ${pathTypeCheck} && (true);`,
        "}",
      ].join("\n"),
    );
  });

  it("scopes a separate path type function to each nested typed path", () => {
    const source = [
      "match /a is Outer {",
      "  match /b is Inner {",
      "    allow create: if true;",
      "  }",
      "}",
    ].join("\n");

    expect(generate(source)).toBe(
      [
        "match /a {",
        "  function is______PathType(data, prev) {",
        "    return is____Outer(data, prev!=null ? prev : null);",
        "  }",
        "  match /b {",
        "    function is______PathType(data, prev) {",
        "      return is____Inner(data, prev!=null ? prev : null);",
        "    }",
        `    allow create: if ${pathTypeCheck} && (true);`,
        "  }",
        "}",
      ].join("\n"),
    );
  });

  it("names the path type function with exactly six underscores", () => {
    const output = generate("match /x is X { allow read: true; }");
    const names = [...output.matchAll(/function (is_+PathType)\(/g)].map((match) => match[1]);

    expect(names).toEqual(["is______PathType"]);
    expect(names[0]!.match(/_/g)).toHaveLength(6);
    expect(output).not.toContain("is____PathType");
  });

  it("auto-adds a write directive to an exactly empty body", () => {
    expect(generate("match /x is X {}")).toBe(
      [
        "match /x {",
        "  function is______PathType(data, prev) {",
        "    return is____X(data, prev!=null ? prev : null);",
        "  }",
        `  allow write: if ${pathTypeCheck};`,
        "}",
      ].join("\n"),
    );
  });
});

describe("typed paths and FW203", () => {
  it("reports FW203 and emits no output for read+write on a typed path", () => {
    const source = ["type X = any", "match /x is X { allow read, write: if true; }"].join("\n");
    const result = compile(source, { language: "rules" });

    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain("FW203");
    expect(result.output).toBeUndefined();
  });

  it("compiles read+write on an untyped path unchanged", () => {
    const result = compile("match /x { allow read, write: if true; }", { language: "rules" });

    expect(result.diagnostics).toEqual([]);
    expect(result.output).toBe(
      [
        "rules_version = '2';",
        "service cloud.firestore {",
        "  match /databases/{database}/documents {",
        "    match /x {",
        "      allow read, write: if true;",
        "    }",
        "  }",
        "}",
      ].join("\n"),
    );
  });
});

describe("paths and directives", () => {
  it("prints every path part form", () => {
    expect(generate("match /a/{b}/{c=**} {}")).toBe("match /a/{b}/{c=**} {\n  \n}");
  });

  it("defaults a missing allow condition to true", () => {
    expect(generate("match /x { allow read }")).toBe("match /x {\n  allow read: if true;\n}");
  });

  it("prints multiple operations in source order", () => {
    expect(generate("match /x { allow read, get, list: true }")).toBe(
      "match /x {\n  allow read, get, list: if true;\n}",
    );
  });

  it("prints a function with no parameters and no return keyword", () => {
    expect(generate("function f() { 'p' }")).toBe("function f() {\n  return 'p';\n}");
  });

  it("prints multiple let bindings before the return", () => {
    expect(generate("function f() { let a = 1; let b = 2; return a + b }")).toBe(
      ["function f() {", "  let a = 1;", "  let b = 2;", "  return a + b;", "}"].join("\n"),
    );
  });
});
