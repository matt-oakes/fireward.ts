import { describe, expect, it } from "vitest";

import { parseExpression } from "../../src/core/parser/expressions.js";

describe("expression diagnostics", () => {
  it("reports a missing expression with a single expected token", () => {
    const { expr, diagnostics } = parseExpression("");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      severity: "error",
      message: "expected an expression, found end of input",
      span: { start: 0, end: 0 },
      label: "found end of input",
      found: "end of input",
    });
    expect(expr).toMatchObject({ kind: "error", span: { start: 0, end: 0 } });
  });

  it("reports a missing closing bracket", () => {
    const { diagnostics } = parseExpression("[1, 2");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected `]`, found end of input",
      span: { start: 5, end: 5 },
      found: "end of input",
    });
  });

  it("reports a missing closing paren", () => {
    const { diagnostics } = parseExpression("f(1");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected `)`, found end of input",
      span: { start: 3, end: 3 },
    });
  });

  it("reports a missing ternary colon", () => {
    const { diagnostics } = parseExpression("a ? b");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected `:`, found end of input",
      span: { start: 5, end: 5 },
    });
  });

  it("reports multiple alternatives in the expected set", () => {
    const { diagnostics } = parseExpression("/");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "unexpected end of input",
      expected: ["a path segment", "`$(expr)`"],
      span: { start: 1, end: 1 },
      found: "end of input",
    });
  });

  it("reports a missing colon after a map key as FW101", () => {
    const { diagnostics } = parseExpression("{ a 1 }");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW101",
      severity: "error",
      message: "expected `:` after map key",
      span: { start: 4, end: 5 },
      label: "found `1`",
      found: "1",
    });
  });

  it("reports === as FW201 with the equality help line", () => {
    const { expr, diagnostics } = parseExpression("a === b");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW201",
      severity: "error",
      message: "`===` is not allowed in .ward expressions",
      span: { start: 2, end: 5 },
      label: "use `==` instead",
      found: "===",
      help: ["Firestore rules have no strict-equality operator; `==` is the equality test"],
    });
    expect(expr).toMatchObject({
      kind: "binary",
      op: "==",
      left: { kind: "var", name: "a" },
      right: { kind: "var", name: "b" },
    });
  });

  it("reports ++ as FW201 without a second missing-operand error", () => {
    const { diagnostics } = parseExpression("4++");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW201",
      message: "`++` is not allowed in .ward expressions",
      span: { start: 1, end: 3 },
      found: "++",
    });
  });

  it("recovers from a forbidden symbol with a hole in a list", () => {
    const { expr, diagnostics } = parseExpression("[1, #, 2]");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW201",
      message: "`#` is not allowed in .ward expressions",
      span: { start: 4, end: 5 },
      found: "#",
    });
    expect(expr).toMatchObject({
      kind: "list",
      elements: [
        { kind: "number", value: 1 },
        { kind: "error", span: { start: 4, end: 5 } },
        { kind: "number", value: 2 },
      ],
    });
  });

  it("keeps parsing after multiple forbidden symbols", () => {
    const { expr, diagnostics } = parseExpression("[1, #, 2, ~]");

    expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["FW201", "FW201"]);
    expect(expr).toMatchObject({
      kind: "list",
      elements: [
        { kind: "number", value: 1 },
        { kind: "error" },
        { kind: "number", value: 2 },
        { kind: "error" },
      ],
    });
  });

  it("reports an unterminated string", () => {
    const { expr, diagnostics } = parseExpression("'abc");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "unterminated string",
      span: { start: 0, end: 4 },
      label: "add a closing quote",
    });
    expect(expr).toMatchObject({ kind: "error", span: { start: 0, end: 4 } });
  });

  it("reports leftover input after a valid expression", () => {
    const { diagnostics } = parseExpression("1 2");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW100",
      message: "expected end of expression, found `2`",
      span: { start: 2, end: 3 },
      found: "2",
    });
  });

  it("attaches the file name when provided", () => {
    const { diagnostics } = parseExpression("", { fileName: "rules.ward" });

    expect(diagnostics[0]?.fileName).toBe("rules.ward");
  });

  it("never throws for malformed input", () => {
    expect(() => parseExpression("???")).not.toThrow();
    expect(() => parseExpression("[1, { a: }, f(,), x[:]]")).not.toThrow();
  });
});
