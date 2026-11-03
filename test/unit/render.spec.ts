import { describe, expect, it } from "vitest";

import { renderDiagnostic, renderInternalError, renderSummary } from "../../src/cli/render.js";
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
});
