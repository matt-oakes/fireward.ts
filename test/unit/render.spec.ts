import { describe, expect, it } from "vitest";

import {
  renderDiagnostic,
  renderDiagnostics,
  renderInternalError,
  renderSummary,
} from "../../src/cli/render.js";
import { compile } from "../../src/core/compile.js";
import type { Diagnostic } from "../../src/core/diagnostics.js";

const diagnostic: Diagnostic = {
  code: "FW202",
  severity: "error",
  message: "expected a top-level declaration",
  span: { start: 0, end: 1 },
  fileName: "broken.ward",
  label: "found `?`",
  help: ["declare a type"],
};

describe("renderDiagnostic", () => {
  it("renders a rustc-style frame", () => {
    expect(renderDiagnostic(diagnostic, "???")).toBe(
      [
        "error[FW202]: expected a top-level declaration",
        "  ┌─ broken.ward:1:1",
        "  │",
        "1 │ ???",
        "  │ ^ found `?`",
        "  │",
        "  = help: declare a type",
      ].join("\n"),
    );
  });

  it("aligns the gutter for multi-digit line numbers", () => {
    const source = `${"\n".repeat(11)}???`;
    const multiDigit: Diagnostic = { ...diagnostic, span: { start: 11, end: 12 } };

    expect(renderDiagnostic(multiDigit, source)).toContain("12 │ ???");
    expect(renderDiagnostic(multiDigit, source)).toContain("   │ ^ found `?`");
  });

  it("renders context and expected sets", () => {
    const rich: Diagnostic = {
      ...diagnostic,
      context: "in type `User` › field `profile`",
      expected: ["`type`", "`match`"],
    };

    const rendered = renderDiagnostic(rich, "???");
    expect(rendered).toContain("  = note: in type `User` › field `profile`");
    expect(rendered).toContain("  = expected: `type`, `match`");
  });

  it("adds ANSI colour only when requested", () => {
    expect(renderDiagnostic(diagnostic, "???")).not.toContain("\u001b[");
    expect(renderDiagnostic(diagnostic, "???", { color: true })).toContain("\u001b[31m");
  });

  it("renders the validator's context note for a type-body diagnostic", () => {
    const source = "type User = { profile: { name: Missing } }";
    const { diagnostics } = compile(source, { language: "rules", fileName: "context.ward" });
    const unknownType = diagnostics.find((entry) => entry.code === "FW204");

    expect(unknownType?.context).toBe("in type `User` › field `profile` › field `name`");
    expect(renderDiagnostic(unknownType!, source)).toContain(
      "  = note: in type `User` › field `profile` › field `name`",
    );
  });
});

describe("renderSummary", () => {
  it("counts errors and warnings", () => {
    const warning: Diagnostic = {
      code: "FW301",
      severity: "warning",
      message: "`string[3]` is deprecated",
      span: { start: 0, end: 1 },
    };

    expect(renderSummary("broken.ward", [diagnostic])).toBe(
      "error: could not compile `broken.ward` (1 error)\nnote: no rules or types were written",
    );
    expect(renderSummary("broken.ward", [diagnostic, diagnostic, warning])).toBe(
      "error: could not compile `broken.ward` (2 errors, 1 warning)\nnote: no rules or types were written",
    );
  });

  it("summarises warnings-only runs without an error line", () => {
    const warning: Diagnostic = {
      code: "FW301",
      severity: "warning",
      message: "`string[3]` is deprecated",
      span: { start: 0, end: 1 },
    };

    expect(renderSummary("warn.ward", [warning])).toBe(
      "warning: `warn.ward` compiled with 1 warning",
    );
    expect(renderSummary("warn.ward", [warning, warning])).toBe(
      "warning: `warn.ward` compiled with 2 warnings",
    );
    expect(renderSummary("empty.ward", [])).toBe("");
  });
});

describe("renderInternalError", () => {
  it("renders the FW900 frame and help line", () => {
    expect(renderInternalError()).toBe(
      [
        "error[FW900]: internal compiler error",
        "  = help: this is a bug; please report it at https://github.com/matt-oakes/fireward.ts/issues",
      ].join("\n"),
    );
  });

  it("colours the internal error only when requested", () => {
    const colored = renderInternalError({ color: true });

    expect(colored).toContain("\u001b[31m");
    expect(stripAnsi(colored)).toBe(renderInternalError());
  });
});

describe("rendering details", () => {
  function frame(diagnostic: Diagnostic, source: string): string[] {
    return renderDiagnostic(diagnostic, source).split("\n");
  }

  it("counts columns in code points but aligns carets by display width", () => {
    const combining: Diagnostic = {
      code: "FW100",
      severity: "error",
      message: "unexpected `b`",
      span: { start: 2, end: 3 },
      label: "found `b`",
    };
    const combiningFrame = frame(combining, "a\u0301b");

    expect(combiningFrame[1]).toContain(":1:3");
    expect(combiningFrame[3]).toBe("1 │ a\u0301b");
    expect(combiningFrame[4]).toBe("  │  ^ found `b`");

    const emoji: Diagnostic = {
      ...combining,
      message: "unexpected `x`",
      span: { start: 2, end: 3 },
      label: "found `x`",
    };
    const emojiFrame = frame(emoji, "😀x");

    expect(emojiFrame[1]).toContain(":1:2");
    expect(emojiFrame[4]).toBe("  │   ^ found `x`");

    const wideSpan: Diagnostic = {
      ...combining,
      message: "unexpected `ハ`",
      span: { start: 0, end: 1 },
      label: "found `ハ`",
    };
    expect(frame(wideSpan, "ハx")[4]).toBe("  │ ^^ found `ハ`");

    const emojiSpan: Diagnostic = {
      ...combining,
      message: "unexpected `😀`",
      span: { start: 0, end: 2 },
      label: "found `😀`",
    };
    expect(frame(emojiSpan, "😀x")[4]).toBe("  │ ^^ found `😀`");
  });

  it("expands tabs to four columns in the excerpt and caret", () => {
    const tabbed: Diagnostic = {
      code: "FW100",
      severity: "error",
      message: "unexpected `x`",
      span: { start: 1, end: 2 },
      label: "found `x`",
    };
    const tabFrame = frame(tabbed, "\tx");

    expect(tabFrame[1]).toContain(":1:2");
    expect(tabFrame[3]).toBe("1 │     x");
    expect(tabFrame[4]).toBe("  │     ^ found `x`");
  });

  it("truncates long lines around the span at 120 columns", () => {
    const lateSource = `${"a".repeat(150)}TARGET${"b".repeat(50)}`;
    const late: Diagnostic = {
      code: "FW100",
      severity: "error",
      message: "unexpected `TARGET`",
      span: { start: 150, end: 156 },
      label: "found `TARGET`",
    };
    const lateFrame = frame(late, lateSource);

    expect(lateFrame[3]).toBe(`1 │ …${"a".repeat(99)}TARGET${"b".repeat(13)}…`);
    expect(lateFrame[4]).toBe(`  │ ${" ".repeat(100)}^^^^^^ found \`TARGET\``);

    const earlySource = `TARGET${"a".repeat(200)}`;
    const early: Diagnostic = { ...late, span: { start: 0, end: 6 } };
    const earlyFrame = frame(early, earlySource);

    expect(earlyFrame[3]).toBe(`1 │ TARGET${"a".repeat(113)}…`);
    expect(earlyFrame[4]).toBe("  │ ^^^^^^ found `TARGET`");
  });

  it("handles CRLF line endings", () => {
    const crlf: Diagnostic = {
      code: "FW100",
      severity: "error",
      message: "unexpected `b`",
      span: { start: 3, end: 4 },
      label: "found `b`",
    };
    const crlfFrame = frame(crlf, "a\r\nb");

    expect(crlfFrame[1]).toContain(":2:1");
    expect(crlfFrame[3]).toBe("2 │ b");
    expect(crlfFrame[4]).toBe("  │ ^ found `b`");
  });

  it("does not truncate a line that is exactly 120 columns", () => {
    const source = "a".repeat(120);
    const exact: Diagnostic = {
      code: "FW100",
      severity: "error",
      message: "unexpected `a`",
      span: { start: 119, end: 120 },
    };

    expect(renderDiagnostic(exact, source)).not.toContain("…");
  });

  it("underlines multi-line spans rustc-style", () => {
    const source = "line one\nline two\nline three";
    const multiline: Diagnostic = {
      code: "FW100",
      severity: "error",
      message: "unexpected input",
      span: { start: 5, end: 20 },
      label: "here",
    };

    expect(renderDiagnostic(multiline, source)).toBe(
      [
        "error[FW100]: unexpected input",
        "  ┌─ <stdin>:1:6",
        "  │",
        "1 │ line one",
        "  │      ^^^",
        "2 │ line two",
        "  │ ^^^^^^^^",
        "3 │ line three",
        "  │ ^^ here",
      ].join("\n"),
    );
  });

  it("renders = expected only when there is more than one alternative", () => {
    const single: Diagnostic = { ...diagnostic, expected: ["="] };
    const multiple: Diagnostic = { ...diagnostic, expected: ["=", ":"] };

    expect(renderDiagnostic(single, "???")).not.toContain("= expected:");
    expect(renderDiagnostic(multiple, "???")).toContain("  = expected: `=`, `:`");
  });

  it("renders context as = note before expected and help", () => {
    const rich: Diagnostic = {
      ...diagnostic,
      context: "in type `User`",
      expected: ["=", ":"],
      help: ["first", "second"],
    };
    const lines = frame(rich, "???");

    expect(lines.slice(-5)).toEqual([
      "  │",
      "  = note: in type `User`",
      "  = expected: `=`, `:`",
      "  = help: first",
      "  = help: second",
    ]);
  });

  it("keeps colour out of the plain rendering and preserves text when stripped", () => {
    const colored = renderDiagnostic(diagnostic, "???", { color: true });
    const plain = renderDiagnostic(diagnostic, "???");

    expect(stripAnsi(colored)).toBe(plain);
    expect(colored).toContain("\u001b[31m");
    expect(colored).toContain("\u001b[36m");
    expect(plain).not.toContain("\u001b[");
  });

  it("uses yellow for warning frames", () => {
    const warning: Diagnostic = {
      code: "FW301",
      severity: "warning",
      message: "`string[3]` is deprecated",
      span: { start: 0, end: 1 },
    };

    expect(renderDiagnostic(warning, "???", { color: true })).toContain("\u001b[33m");
  });

  it("renders diagnostics in source order", () => {
    const later: Diagnostic = {
      code: "FW100",
      severity: "error",
      message: "later",
      span: { start: 6, end: 7 },
    };
    const earlier: Diagnostic = {
      code: "FW100",
      severity: "error",
      message: "earlier",
      span: { start: 0, end: 1 },
    };

    const rendered = renderDiagnostics("order.ward", [later, earlier], "first\nsecond");

    expect(rendered.indexOf("earlier")).toBeLessThan(rendered.indexOf("later"));
  });

  it("renders nothing when there are no diagnostics and falls back to the run file name", () => {
    expect(renderDiagnostics("empty.ward", [], "???")).toBe("");

    const unnamed: Diagnostic = {
      code: "FW100",
      severity: "error",
      message: "unexpected input",
      span: { start: 0, end: 1 },
    };

    expect(renderDiagnostics("fallback.ward", [unnamed], "???")).toContain("fallback.ward:1:1");
  });

  it("colours the summary by severity", () => {
    const warning: Diagnostic = {
      code: "FW301",
      severity: "warning",
      message: "`string[3]` is deprecated",
      span: { start: 0, end: 1 },
    };

    expect(renderSummary("broken.ward", [diagnostic], { color: true })).toContain("\u001b[31m");
    expect(renderSummary("warn.ward", [warning], { color: true })).toContain("\u001b[33m");
    expect(stripAnsi(renderSummary("warn.ward", [warning], { color: true }))).toBe(
      renderSummary("warn.ward", [warning]),
    );
  });
});

const ANSI_PATTERN = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

function stripAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, "");
}

type CaseDiagnostic = Omit<Diagnostic, "span"> & {
  span: { find: string; after?: string };
};

type PrototypeCase = {
  file: string;
  source: string;
  diagnostics: CaseDiagnostic[];
  expected: string;
};

function resolveSpan(source: string, spec: CaseDiagnostic["span"]): Diagnostic["span"] {
  const from = spec.after === undefined ? 0 : source.indexOf(spec.after) + spec.after.length;
  const start = source.indexOf(spec.find, from);

  if (start < 0) {
    throw new Error(`fixture span not found: ${spec.find}`);
  }

  return { start, end: start + spec.find.length };
}

function renderCase(testCase: PrototypeCase): string {
  const diagnostics = testCase.diagnostics.map((item) => ({
    ...item,
    span: resolveSpan(testCase.source, item.span),
  }));

  return renderDiagnostics(testCase.file, diagnostics, testCase.source);
}

const PROTOTYPE_CASES: PrototypeCase[] = [
  {
    file: "missing-equals.ward",
    source: [
      "type User {",
      "  name: string",
      "  age?: int",
      "}",
      "",
      "match /users/{id} is User {",
      "  allow read: true;",
      "}",
      "",
    ].join("\n"),
    diagnostics: [
      {
        code: "FW102",
        severity: "error",
        message: "expected `=` after type name",
        expected: ["="],
        found: "{",
        span: { find: "{" },
        label: "found `{`",
        help: ["type declarations look like `type User = { ... }`"],
      },
    ],
    expected: [
      "error[FW102]: expected `=` after type name",
      "  ┌─ missing-equals.ward:1:11",
      "  │",
      "1 │ type User {",
      "  │           ^ found `{`",
      "  │",
      "  = help: type declarations look like `type User = { ... }`",
      "",
      "error: could not compile `missing-equals.ward` (1 error)",
      "note: no rules or types were written",
    ].join("\n"),
  },
  {
    file: "forbidden-symbol.ward",
    source: [
      "match /posts/{postId} {",
      "  allow read: if request.auth.uid === resource.data.authorId;",
      "  allow write: if request.auth != null;",
      "}",
      "",
    ].join("\n"),
    diagnostics: [
      {
        code: "FW201",
        severity: "error",
        message: "`===` is not allowed in .ward expressions",
        found: "===",
        span: { find: "===" },
        label: "use `==` instead",
        help: ["Firestore rules have no strict-equality operator; `==` is the equality test"],
      },
    ],
    expected: [
      "error[FW201]: `===` is not allowed in .ward expressions",
      "  ┌─ forbidden-symbol.ward:2:35",
      "  │",
      "2 │   allow read: if request.auth.uid === resource.data.authorId;",
      "  │                                   ^^^ use `==` instead",
      "  │",
      "  = help: Firestore rules have no strict-equality operator; `==` is the equality test",
      "",
      "error: could not compile `forbidden-symbol.ward` (1 error)",
      "note: no rules or types were written",
    ].join("\n"),
  },
  {
    file: "wrapper.ward",
    source: [
      "service cloud.firestore {",
      "  match /databases/{database}/documents {",
      "    match /users/{id} {",
      "      allow read: true;",
      "    }",
      "  }",
      "}",
      "",
    ].join("\n"),
    diagnostics: [
      {
        code: "FW202",
        severity: "error",
        message: "expected a top-level declaration",
        expected: ["type", "function", "match", "NAME = ..."],
        found: "service",
        span: { find: "service cloud.firestore" },
        label: "found `service`; Fireward adds this wrapper for you",
        help: [
          "a .ward file contains only `type`, `function`, and `match` declarations, plus option assignments like `rules_version = '2'`",
          "the generated rules already include the `service cloud.firestore` and `/databases/{database}/documents` wrappers",
        ],
      },
    ],
    expected: [
      "error[FW202]: expected a top-level declaration",
      "  ┌─ wrapper.ward:1:1",
      "  │",
      "1 │ service cloud.firestore {",
      "  │ ^^^^^^^^^^^^^^^^^^^^^^^ found `service`; Fireward adds this wrapper for you",
      "  │",
      "  = expected: `type`, `function`, `match`, `NAME = ...`",
      "  = help: a .ward file contains only `type`, `function`, and `match` declarations, plus option assignments like `rules_version = '2'`",
      "  = help: the generated rules already include the `service cloud.firestore` and `/databases/{database}/documents` wrappers",
      "",
      "error: could not compile `wrapper.ward` (1 error)",
      "note: no rules or types were written",
    ].join("\n"),
  },
  {
    file: "read-write.ward",
    source: [
      "type User = {",
      "  name: string",
      "}",
      "",
      "match /users/{id} is User {",
      "  allow read, write: true;",
      "}",
      "",
    ].join("\n"),
    diagnostics: [
      {
        code: "FW203",
        severity: "error",
        message: "`read` and `write` cannot share one `allow` directive on a typed path",
        found: "read, write",
        span: { find: "read, write" },
        label: "split into separate directives",
        help: [
          "write `allow read: ...;` and `allow write: ...;` on separate lines",
          "Fireward adds the path type check to write directives; it can't run on a read (upstream issue #37)",
        ],
      },
    ],
    expected: [
      "error[FW203]: `read` and `write` cannot share one `allow` directive on a typed path",
      "  ┌─ read-write.ward:6:9",
      "  │",
      "6 │   allow read, write: true;",
      "  │         ^^^^^^^^^^^ split into separate directives",
      "  │",
      "  = help: write `allow read: ...;` and `allow write: ...;` on separate lines",
      "  = help: Fireward adds the path type check to write directives; it can't run on a read (upstream issue #37)",
      "",
      "error: could not compile `read-write.ward` (1 error)",
      "note: no rules or types were written",
    ].join("\n"),
  },
  {
    file: "nested-typo.ward",
    source: [
      "type User = {",
      "  profile: {",
      "    contact: {",
      "      email: string",
      "      phone?: int",
      "    }",
      "    name string",
      "  }",
      "}",
      "",
      "match /users/{id} is User {",
      "  allow read: true;",
      "}",
      "",
    ].join("\n"),
    diagnostics: [
      {
        code: "FW101",
        severity: "error",
        message: "expected `:` after field name",
        expected: [":"],
        found: "string",
        span: { after: "name ", find: "string" },
        label: "found `string`",
        context: "in type `User` › field `profile`",
        help: ["fields look like `name: string` or `name?: string`"],
      },
    ],
    expected: [
      "error[FW101]: expected `:` after field name",
      "  ┌─ nested-typo.ward:7:10",
      "  │",
      "7 │     name string",
      "  │          ^^^^^^ found `string`",
      "  │",
      "  = note: in type `User` › field `profile`",
      "  = help: fields look like `name: string` or `name?: string`",
      "",
      "error: could not compile `nested-typo.ward` (1 error)",
      "note: no rules or types were written",
    ].join("\n"),
  },
  {
    file: "many-errors.ward",
    source: [
      "rules_version = '2'",
      "",
      "type User {",
      "  name: string",
      "  age?: int",
      "}",
      "",
      "type Legacy = {",
      "  tags: string[3]",
      "}",
      "",
      "match /users/{id} is User {",
      "  allow read, write: true;",
      "  allow read: if request.auth.uid === resource.data.ownerId;",
      "}",
      "",
    ].join("\n"),
    diagnostics: [
      {
        code: "FW102",
        severity: "error",
        message: "expected `=` after type name",
        expected: ["="],
        found: "{",
        span: { find: "{" },
        label: "found `{`",
        help: ["type declarations look like `type User = { ... }`"],
      },
      {
        code: "FW301",
        severity: "warning",
        message: "`string[3]` is deprecated",
        span: { find: "string[3]" },
        label: "use a tuple: `[string, string, string]`",
        help: [
          "`T[n]` was the old fixed-length list syntax; `T[]` is an unvalidated list, and `[T, T, T]` is a tuple",
        ],
      },
      {
        code: "FW203",
        severity: "error",
        message: "`read` and `write` cannot share one `allow` directive on a typed path",
        found: "read, write",
        span: { find: "read, write" },
        label: "split into separate directives",
        help: [
          "write `allow read: ...;` and `allow write: ...;` on separate lines",
          "Fireward adds the path type check to write directives; it can't run on a read (upstream issue #37)",
        ],
      },
      {
        code: "FW201",
        severity: "error",
        message: "`===` is not allowed in .ward expressions",
        found: "===",
        span: { find: "===" },
        label: "use `==` instead",
        help: ["Firestore rules have no strict-equality operator; `==` is the equality test"],
      },
    ],
    expected: [
      "error[FW102]: expected `=` after type name",
      "  ┌─ many-errors.ward:3:11",
      "  │",
      "3 │ type User {",
      "  │           ^ found `{`",
      "  │",
      "  = help: type declarations look like `type User = { ... }`",
      "",
      "warning[FW301]: `string[3]` is deprecated",
      "  ┌─ many-errors.ward:9:9",
      "  │",
      "9 │   tags: string[3]",
      "  │         ^^^^^^^^^ use a tuple: `[string, string, string]`",
      "  │",
      "  = help: `T[n]` was the old fixed-length list syntax; `T[]` is an unvalidated list, and `[T, T, T]` is a tuple",
      "",
      "error[FW203]: `read` and `write` cannot share one `allow` directive on a typed path",
      "   ┌─ many-errors.ward:13:9",
      "   │",
      "13 │   allow read, write: true;",
      "   │         ^^^^^^^^^^^ split into separate directives",
      "   │",
      "   = help: write `allow read: ...;` and `allow write: ...;` on separate lines",
      "   = help: Fireward adds the path type check to write directives; it can't run on a read (upstream issue #37)",
      "",
      "error[FW201]: `===` is not allowed in .ward expressions",
      "   ┌─ many-errors.ward:14:35",
      "   │",
      "14 │   allow read: if request.auth.uid === resource.data.ownerId;",
      "   │                                   ^^^ use `==` instead",
      "   │",
      "   = help: Firestore rules have no strict-equality operator; `==` is the equality test",
      "",
      "error: could not compile `many-errors.ward` (3 errors, 1 warning)",
      "note: no rules or types were written",
    ].join("\n"),
  },
  {
    file: "warnings.ward",
    source: [
      "type Legacy = {",
      "  tags: string[3]",
      "  uid: const string",
      "}",
      "",
      "match /legacy/{id} is Legacy {",
      "  allow read: true;",
      "}",
      "",
    ].join("\n"),
    diagnostics: [
      {
        code: "FW301",
        severity: "warning",
        message: "`string[3]` is deprecated",
        span: { find: "string[3]" },
        label: "use a tuple: `[string, string, string]`",
        help: [
          "`T[n]` was the old fixed-length list syntax; `T[]` is an unvalidated list, and `[T, T, T]` is a tuple",
        ],
      },
      {
        code: "FW302",
        severity: "warning",
        message: "`const` is the legacy spelling of `readonly`",
        span: { find: "const" },
        label: "prefer `readonly`",
        help: [
          "`readonly` was introduced in Fireward 1.6.0; `const` still works but is deprecated",
        ],
      },
    ],
    expected: [
      "warning[FW301]: `string[3]` is deprecated",
      "  ┌─ warnings.ward:2:9",
      "  │",
      "2 │   tags: string[3]",
      "  │         ^^^^^^^^^ use a tuple: `[string, string, string]`",
      "  │",
      "  = help: `T[n]` was the old fixed-length list syntax; `T[]` is an unvalidated list, and `[T, T, T]` is a tuple",
      "",
      "warning[FW302]: `const` is the legacy spelling of `readonly`",
      "  ┌─ warnings.ward:3:8",
      "  │",
      "3 │   uid: const string",
      "  │        ^^^^^ prefer `readonly`",
      "  │",
      "  = help: `readonly` was introduced in Fireward 1.6.0; `const` still works but is deprecated",
      "",
      "warning: `warnings.ward` compiled with 2 warnings",
    ].join("\n"),
  },
  {
    file: "unicode.ward",
    source: [
      "type Localised = {",
      '  "ハロー・ワールド" string',
      '  "abc": {',
      '    readonly "..-": {',
      '      "]": float',
      "    }",
      "  }",
      "}",
      "",
    ].join("\n"),
    diagnostics: [
      {
        code: "FW101",
        severity: "error",
        message: "expected `:` after field name",
        expected: [":"],
        found: "string",
        span: { after: '"ハロー・ワールド" ', find: "string" },
        label: "found `string`",
        help: ["fields look like `name: string` or `name?: string`"],
      },
    ],
    expected: [
      "error[FW101]: expected `:` after field name",
      "  ┌─ unicode.ward:2:14",
      "  │",
      '2 │   "ハロー・ワールド" string',
      "  │                      ^^^^^^ found `string`",
      "  │",
      "  = help: fields look like `name: string` or `name?: string`",
      "",
      "error: could not compile `unicode.ward` (1 error)",
      "note: no rules or types were written",
    ].join("\n"),
  },
];

describe("prototype diagnostic cases", () => {
  for (const testCase of PROTOTYPE_CASES) {
    it(`renders ${testCase.file}`, () => {
      expect(renderCase(testCase)).toBe(testCase.expected);
    });
  }
});
