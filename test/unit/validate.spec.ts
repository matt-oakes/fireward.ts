import { describe, expect, it } from "vitest";

import { compile } from "../../src/core/compile.js";
import { parse } from "../../src/core/parser/index.js";
import { validate } from "../../src/core/validate.js";

const UNTYPED_PATH_RULES = [
  "rules_version = '2';",
  "service cloud.firestore {",
  "  match /databases/{database}/documents {",
  "    match /x {",
  "      allow read, write: if true;",
  "    }",
  "  }",
  "}",
].join("\n");

function validateSource(source: string, fileName = "test.ward") {
  const { ast, diagnostics } = parse(source, { fileName });

  expect(diagnostics).toEqual([]);
  return validate(ast, { source, fileName });
}

function onlyDiagnostic(source: string, code: string, fileName = "test.ward") {
  const diagnostics = validateSource(source, fileName);

  expect(diagnostics).toHaveLength(1);
  expect(diagnostics[0]?.code).toBe(code);
  return diagnostics[0]!;
}

describe("compile output contract", () => {
  it("returns output when there are only warnings", () => {
    const result = compile("type X = { a: string[3] }", {
      language: "rules",
      fileName: "warn.ward",
    });

    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["FW301"]);
    expect(result.output).toContain("function is____X(data, prev)");
    expect(result.output?.endsWith("\n")).toBe(false);
  });

  it("returns output for const warnings", () => {
    const result = compile("type X = { a: const string }", {
      language: "rules",
      fileName: "const.ward",
    });

    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["FW302"]);
    expect(result.output).toContain("function is____X(data, prev)");
    expect(result.output?.endsWith("\n")).toBe(false);
  });

  it("compiles untyped allow read, write", () => {
    const result = compile("match /x { allow read, write: true; }", {
      language: "rules",
    });

    expect(result.diagnostics).toEqual([]);
    expect(result.output).toBe(UNTYPED_PATH_RULES);
  });

  it("returns no output when there are errors", () => {
    const result = compile("type X = { a: Missing }", {
      language: "rules",
      fileName: "error.ward",
    });

    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["FW204"]);
    expect(result.output).toBeUndefined();
  });

  it("returns no output when errors and warnings are mixed", () => {
    const result = compile("type X = { a: string[3], b: Missing }", {
      language: "rules",
      fileName: "mixed.ward",
    });

    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["FW301", "FW204"]);
    expect(result.output).toBeUndefined();
  });

  it("passes the source and file name to validation", () => {
    const result = compile(["type User = string", "type User = int"].join("\n"), {
      language: "rules",
      fileName: "dup.ward",
    });
    const duplicate = result.diagnostics.find((diagnostic) => diagnostic.code === "FW205");

    expect(duplicate?.fileName).toBe("dup.ward");
    expect(duplicate?.help).toEqual(["first declared at dup.ward:1:6"]);
  });

  it("reports exactly one FW209 per unsafe integer literal", () => {
    const result = compile("function f() { return 9007199254740992 }", {
      language: "rules",
    });

    expect(result.diagnostics.filter((diagnostic) => diagnostic.code === "FW209")).toHaveLength(1);
  });
});

describe("validate without source text", () => {
  it("still reports diagnostics with structural fallbacks", () => {
    const { ast } = parse("type X = { a: string[3], b: const int }");
    const diagnostics = validate(ast);

    expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["FW301", "FW302"]);
    expect(diagnostics[0]?.message).toBe("`string[3]` is deprecated");
  });
});

describe("validator purity", () => {
  it("does not mutate the AST", () => {
    const source = [
      'type User = { a: string[2], b: const int, "c/d": string, allow create: true }',
      "type Broken = Unknown",
      "match /x is User {",
      "  allow read, write: true;",
      "  function f() { let a.b = 1; return 9007199254740992 }",
      "}",
    ].join("\n");
    const { ast, diagnostics } = parse(source, { fileName: "pure.ward" });

    expect(diagnostics).toEqual([]);
    deepFreeze(ast);
    const before = JSON.stringify(ast);

    expect(() => validate(ast, { source, fileName: "pure.ward" })).not.toThrow();
    expect(JSON.stringify(ast)).toBe(before);
  });
});

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }

  return value;
}

describe("FW204 unknown type names", () => {
  it("rejects a type name that is never declared", () => {
    const source = "type X = { a: Missing }";
    const diagnostic = onlyDiagnostic(source, "FW204");
    const start = source.indexOf("Missing");

    expect(diagnostic).toMatchObject({
      code: "FW204",
      severity: "error",
      message: "unknown type `Missing`",
      span: { start, end: start + "Missing".length },
      label: "not declared",
      help: ["declare it with `type Missing = ...`"],
      fileName: "test.ward",
    });
  });

  it("accepts every primitive type name", () => {
    const source =
      "type X = list | string | bool | timestamp | null | int | float | map | any | latlng";

    expect(validateSource(source)).toEqual([]);
  });

  it("accepts declared type names, including recursive ones", () => {
    const source = ["type A = string", "type B = { a: A, self?: B }"].join("\n");

    expect(validateSource(source)).toEqual([]);
  });

  it("checks type names in match path types", () => {
    const source = "match /x is Missing {}";

    expect(onlyDiagnostic(source, "FW204").message).toBe("unknown type `Missing`");
  });

  it("checks type names nested in tuples, lists, and groups", () => {
    const source = "type X = [{ a: Missing } | Other][]";

    expect(
      validateSource(source)
        .filter((diagnostic) => diagnostic.code === "FW204")
        .map((diagnostic) => diagnostic.message),
    ).toEqual(["unknown type `Missing`", "unknown type `Other`"]);
  });
});

describe("FW205 duplicate type names", () => {
  it("rejects a type name declared more than once", () => {
    const source = ["type User = string", "type User = int"].join("\n");
    const diagnostic = onlyDiagnostic(source, "FW205");
    const start = source.indexOf("User", source.indexOf("User") + 1);

    expect(diagnostic).toMatchObject({
      code: "FW205",
      severity: "error",
      message: "type `User` is declared more than once",
      span: { start, end: start + "User".length },
      label: "duplicate declaration",
      help: ["first declared at test.ward:1:6"],
      fileName: "test.ward",
    });
  });

  it("computes the first declaration's line and column", () => {
    const source = ["", "  type User = string", "type User = int"].join("\n");

    expect(onlyDiagnostic(source, "FW205").help).toEqual(["first declared at test.ward:2:8"]);
  });

  it("points every duplicate at the first declaration", () => {
    const source = ["type User = string", "type User = int", "type User = bool"].join("\n");
    const diagnostics = validateSource(source).filter((diagnostic) => diagnostic.code === "FW205");

    expect(diagnostics).toHaveLength(2);
    expect(diagnostics.map((diagnostic) => diagnostic.help)).toEqual([
      ["first declared at test.ward:1:6"],
      ["first declared at test.ward:1:6"],
    ]);
  });
});

describe("FW206 banned number type", () => {
  it("rejects number in a type position", () => {
    const source = "type X = { a: number }";
    const diagnostic = onlyDiagnostic(source, "FW206");
    const start = source.indexOf("number");

    expect(diagnostic).toMatchObject({
      code: "FW206",
      severity: "error",
      message: "type `number` is not allowed",
      span: { start, end: start + "number".length },
      label: "use `int` or `float`",
      help: ["`number` is ambiguous; use `int` or `float` explicitly"],
      fileName: "test.ward",
    });
  });

  it("rejects number in a union", () => {
    const source = "type X = number | string";

    expect(onlyDiagnostic(source, "FW206").message).toBe("type `number` is not allowed");
  });
});

describe("FW207 invalid quoted field names", () => {
  it("rejects a quoted field name containing a slash", () => {
    const source = 'type X = { "a/b": string }';
    const diagnostic = onlyDiagnostic(source, "FW207");
    const start = source.indexOf('"a/b"');

    expect(diagnostic).toMatchObject({
      code: "FW207",
      severity: "error",
      message: "field `a/b` contains an illegal character `/`",
      span: { start, end: start + '"a/b"'.length },
      fileName: "test.ward",
    });
    expect(diagnostic.label).toBeUndefined();
    expect(diagnostic.help).toBeUndefined();
  });

  it("rejects quoted field names consisting entirely of periods", () => {
    for (const name of ["", ".", "..", "..."]) {
      const source = `type X = { "${name}": string }`;

      expect(onlyDiagnostic(source, "FW207").message).toBe(
        `field \`${name}\` cannot consist entirely of periods`,
      );
    }
  });

  it("rejects quoted field names matching __.*__", () => {
    for (const name of ["__x__", "____", "__a b__"]) {
      const source = `type X = { "${name}": string }`;

      expect(onlyDiagnostic(source, "FW207").message).toBe(
        `field \`${name}\` cannot match \`__.*__\``,
      );
    }
  });

  it("allows __ and ___ and names with a single dot", () => {
    for (const name of ["__", "___", "hello.", "a.b"]) {
      const source = `type X = { "${name}": string }`;

      expect(validateSource(source)).toEqual([]);
    }
  });

  it("does not check unquoted field names", () => {
    expect(validateSource("type X = { a_b: string }")).toEqual([]);
  });
});

describe("FW208 invalid let names", () => {
  it("rejects a dotted let name", () => {
    const source = "function f() { let a.b = 1; return 1 }";
    const diagnostic = onlyDiagnostic(source, "FW208");
    const start = source.indexOf("a.b");

    expect(diagnostic).toMatchObject({
      code: "FW208",
      severity: "error",
      message: "`let` name must be an identifier",
      span: { start, end: start + "a.b".length },
      label: "found `a.b`",
      help: ["let bindings look like `let name = expression;`"],
      fileName: "test.ward",
    });
  });

  it("accepts identifier let names, including $ and _", () => {
    for (const name of ["a", "_a", "$a", "a1"]) {
      const source = `function f() { let ${name} = 1; return ${name} }`;

      expect(validateSource(source)).toEqual([]);
    }
  });

  it("rejects reserved words as let names", () => {
    for (const name of ["true", "false", "null"]) {
      const source = `function f() { let ${name} = 1; return 1 }`;
      const diagnostic = onlyDiagnostic(source, "FW208");

      expect(diagnostic.label).toBe(`found \`${name}\``);
      expect(diagnostic.span).toEqual({
        start: source.indexOf(name),
        end: source.indexOf(name) + name.length,
      });
    }
  });

  it("rejects a let name with a stray semicolon", () => {
    const source = "function f() { let a; = 1; return 1 }";
    const diagnostic = onlyDiagnostic(source, "FW208");
    const start = source.indexOf("a;");

    expect(diagnostic.label).toBe("found `a;`");
    expect(diagnostic.span).toEqual({ start, end: start + "a;".length });
  });

  it("rejects a literal let name", () => {
    const source = 'function f() { let "a" = 1; return 1 }';

    expect(onlyDiagnostic(source, "FW208").label).toBe('found `"a"`');
  });

  it("accepts trivia between the let name and =", () => {
    const source = "function f() { let a // the name\n = 1; return a }";

    expect(validateSource(source)).toEqual([]);
  });

  it("does not emit output for an invalid let name", () => {
    const result = compile("function f() { let true = 1; return 1 }", { language: "rules" });

    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["FW208"]);
    expect(result.output).toBeUndefined();
  });
});

describe("diagnostic context", () => {
  it("names the enclosing type for a top-level type reference", () => {
    const source = "type X = Missing";

    expect(onlyDiagnostic(source, "FW204").context).toBe("in type `X`");
  });

  it("names the enclosing type and field for a field type reference", () => {
    const source = "type X = { a: Missing }";

    expect(onlyDiagnostic(source, "FW204").context).toBe("in type `X` › field `a`");
  });

  it("includes the full path for nested inline types", () => {
    const source = "type X = { a: { b: Missing } }";

    expect(onlyDiagnostic(source, "FW204").context).toBe("in type `X` › field `a` › field `b`");
  });

  it("keeps the enclosing field path through tuples, lists, and groups", () => {
    for (const type of ["[Missing]", "Missing[]", "(Missing | string)"]) {
      const source = `type X = { a: ${type} }`;

      expect(onlyDiagnostic(source, "FW204").context).toBe("in type `X` › field `a`");
    }
  });

  it("sets context for FW206, FW207, FW301, and FW302", () => {
    const cases: Array<[string, string]> = [
      ["type X = { a: number }", "in type `X` › field `a`"],
      ['type X = { "a/b": string }', "in type `X` › field `a/b`"],
      ["type X = { a: string[3] }", "in type `X` › field `a`"],
      ["type X = { a: const string }", "in type `X` › field `a`"],
    ];

    for (const [source, context] of cases) {
      const diagnostics = validateSource(source);

      expect(diagnostics).toHaveLength(1);
      expect(diagnostics[0]?.context).toBe(context);
    }
  });

  it("leaves context unset outside type bodies", () => {
    const source = "match /x is Missing {}";

    expect(onlyDiagnostic(source, "FW204").context).toBeUndefined();
  });
});

describe("FW209 unsafe integer literals", () => {
  it("rejects an integer outside the safe range", () => {
    const source = "function f() { return 9007199254740992 }";
    const diagnostic = onlyDiagnostic(source, "FW209");
    const start = source.indexOf("9007199254740992");

    expect(diagnostic).toMatchObject({
      code: "FW209",
      severity: "error",
      message: "integer literal is outside the safe integer range",
      span: { start, end: start + "9007199254740992".length },
      label: "found `9007199254740992`",
      help: ["JavaScript can represent integers exactly up to 2^53 - 1"],
      fileName: "test.ward",
    });
  });

  it("uses the source spelling in the label", () => {
    const source = "function f() { return 9007199254740993 }";

    expect(onlyDiagnostic(source, "FW209").label).toBe("found `9007199254740993`");
  });

  it("accepts the largest safe integer", () => {
    const source = "function f() { return 9007199254740991 }";

    expect(validateSource(source)).toEqual([]);
  });

  it("checks integers nested in expressions", () => {
    const source = "function f() { return [1, 9007199254740992] }";

    expect(onlyDiagnostic(source, "FW209").message).toBe(
      "integer literal is outside the safe integer range",
    );
  });
});

describe("FW301 legacy list syntax", () => {
  it("warns about T[n] with the actual element type and size", () => {
    const source = "type X = { tags: string[3] }";
    const diagnostic = onlyDiagnostic(source, "FW301");
    const start = source.indexOf("string[3]");

    expect(diagnostic).toMatchObject({
      code: "FW301",
      severity: "warning",
      message: "`string[3]` is deprecated",
      span: { start, end: start + "string[3]".length },
      label: "use a tuple: `[string, string, string]`",
      help: [
        "`T[n]` was the old fixed-length list syntax; `T[]` is an unvalidated list, and `[T, T, T]` is a tuple",
      ],
      fileName: "test.ward",
    });
  });

  it("uses the written element type in the message and label", () => {
    const source = "type X = { tags: (string | int)[2] }";
    const diagnostic = onlyDiagnostic(source, "FW301");

    expect(diagnostic.message).toBe("`(string | int)[2]` is deprecated");
    expect(diagnostic.label).toBe("use a tuple: `[(string | int), (string | int)]`");
  });

  it("warns for legacy lists nested inside other types", () => {
    const source = "type X = [string[2]]";
    const diagnostic = onlyDiagnostic(source, "FW301");
    const start = source.indexOf("string[2]");

    expect(diagnostic.span).toEqual({ start, end: start + "string[2]".length });
  });
});

describe("FW302 legacy const", () => {
  it("warns about const and points at the keyword", () => {
    const source = "type X = { a: const string }";
    const diagnostic = onlyDiagnostic(source, "FW302");
    const start = source.indexOf("const");

    expect(diagnostic).toMatchObject({
      code: "FW302",
      severity: "warning",
      message: "`const` is deprecated",
      span: { start, end: start + "const".length },
      label: "use `readonly` instead",
      help: ["`const` is the legacy spelling of `readonly`"],
      fileName: "test.ward",
    });
  });

  it("finds const after an optional marker", () => {
    const source = "type X = { a?: const string }";
    const diagnostic = onlyDiagnostic(source, "FW302");
    const start = source.indexOf("const");

    expect(diagnostic.span).toEqual({ start, end: start + "const".length });
  });

  it("does not warn about readonly", () => {
    expect(validateSource("type X = { readonly a: string }")).toEqual([]);
  });

  it("warns for nested const fields", () => {
    const source = "type X = { a: { b: const int } }";

    expect(onlyDiagnostic(source, "FW302").message).toBe("`const` is deprecated");
  });
});

describe("FW203 read+write on a typed path", () => {
  it("rejects read and write sharing one directive on a typed path", () => {
    const source = [
      "match /x is X {",
      "  allow read, write: true;",
      "}",
      "type X = { a: string }",
    ].join("\n");
    const diagnostic = onlyDiagnostic(source, "FW203");
    const start = source.indexOf("read, write");

    expect(diagnostic).toMatchObject({
      code: "FW203",
      severity: "error",
      message: "`read` and `write` cannot share one `allow` directive on a typed path",
      span: { start, end: start + "read, write".length },
      label: "split into separate directives",
      help: [
        "write `allow read: ...;` and `allow write: ...;` on separate lines",
        "Fireward adds the path type check to write directives; it can't run on a read (upstream issue #37)",
      ],
      fileName: "test.ward",
    });
  });

  it("names the actual operations", () => {
    const source = ["match /x is X {", "  allow get, create: true;", "}", "type X = any"].join(
      "\n",
    );

    expect(onlyDiagnostic(source, "FW203").message).toBe(
      "`get` and `create` cannot share one `allow` directive on a typed path",
    );
  });

  it("keeps untyped allow read, write valid", () => {
    const source = "match /x { allow read, write: true; }";

    expect(validateSource(source)).toEqual([]);
  });

  it("treats delete as neutral", () => {
    for (const ops of ["read, delete", "delete, write", "delete"]) {
      const source = `match /x is X { allow ${ops}: true; } type X = any`;

      expect(validateSource(source)).toEqual([]);
    }
  });

  it("still rejects read, write, delete on a typed path", () => {
    const source = "match /x is X { allow read, write, delete: true; } type X = any";

    expect(onlyDiagnostic(source, "FW203").message).toBe(
      "`read` and `write` cannot share one `allow` directive on a typed path",
    );
  });

  it("checks nested matches independently", () => {
    const source = [
      "match /outer {",
      "  allow read, write: true;",
      "  match /inner is X {",
      "    allow read, write: true;",
      "  }",
      "}",
      "type X = any",
    ].join("\n");
    const diagnostics = validateSource(source).filter((diagnostic) => diagnostic.code === "FW203");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.span.start).toBe(source.indexOf("read, write", 40));
  });
});
