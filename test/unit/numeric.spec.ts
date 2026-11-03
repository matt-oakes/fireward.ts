import { describe, expect, it } from "vitest";

import { parseExpression } from "../../src/core/parser/expressions.js";
import { formatFloat, formatNumber, printExpression } from "../../src/core/printer.js";

const fixtures: Array<[source: string, output: string]> = [
  ["0", "0"],
  ["0.0", "0.0"],
  ["3.0", "3.0"],
  ["3.14", "3.14"],
  ["3 . 14", "3.14"],
  ["- 3.5", "-3.5"],
  ["0.01", "1.0e-2"],
  ["0.0001", "1.0e-4"],
  ["1000000.0", "1000000.0"],
  ["10000000.0", "1.0e7"],
  ["1000000000000000000000.0", "1.0e21"],
  ["9007199254740991", "9007199254740991"],
];

describe("numeric formatter", () => {
  it.each(fixtures)("formats %s as %s", (source, expected) => {
    const { expr, diagnostics } = parseExpression(source);

    expect(diagnostics).toEqual([]);
    expect(printExpression(expr)).toBe(expected);
  });

  it("uses Haskell-shaped fixed and exponential notation", () => {
    expect(formatFloat(0)).toBe("0.0");
    expect(formatFloat(3)).toBe("3.0");
    expect(formatFloat(3.14)).toBe("3.14");
    expect(formatFloat(0.1)).toBe("0.1");
    expect(formatFloat(0.01)).toBe("1.0e-2");
    expect(formatFloat(0.0001)).toBe("1.0e-4");
    expect(formatFloat(1_000_000)).toBe("1000000.0");
    expect(formatFloat(10_000_000)).toBe("1.0e7");
    expect(formatFloat(1e21)).toBe("1.0e21");
    expect(formatFloat(1.5e-7)).toBe("1.5e-7");
    expect(formatFloat(123.456)).toBe("123.456");
  });

  it("prints integers with String(value)", () => {
    expect(formatNumber(0, "int")).toBe("0");
    expect(formatNumber(7, "int")).toBe("7");
    expect(formatNumber(9007199254740991, "int")).toBe("9007199254740991");
  });

  it("prints floats through the deterministic formatter", () => {
    expect(formatNumber(3, "float")).toBe("3.0");
    expect(formatNumber(3.14, "float")).toBe("3.14");
  });

  it("canonicalises leading zeros in integer literals", () => {
    const { expr, diagnostics } = parseExpression("007");

    expect(diagnostics).toEqual([]);
    expect(printExpression(expr)).toBe("7");
  });

  it("reports unsafe integer literals as FW209", () => {
    const { expr, diagnostics } = parseExpression("9007199254740992");

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "FW209",
      severity: "error",
      message: "integer literal is outside the safe integer range",
      found: "9007199254740992",
      span: { start: 0, end: 16 },
      label: "found `9007199254740992`",
      help: ["JavaScript can represent integers exactly up to 2^53 - 1"],
    });
    expect(expr).toMatchObject({ kind: "number", numberKind: "int" });
  });

  it("accepts the largest safe integer", () => {
    const { expr, diagnostics } = parseExpression("9007199254740991");

    expect(diagnostics).toEqual([]);
    expect(printExpression(expr)).toBe("9007199254740991");
  });
});
