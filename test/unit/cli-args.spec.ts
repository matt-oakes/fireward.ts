import { describe, expect, it } from "vitest";

import { parseArgs } from "../../src/cli/args.js";

function expectOk(argv: string[]) {
  const result = parseArgs(argv);
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return result.args;
}

function expectError(argv: string[]) {
  const result = parseArgs(argv);
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error("expected an argument error");
  }
  return result.error;
}

describe("parseArgs", () => {
  it("defaults to stdin, stdout, and rules", () => {
    expect(expectOk([])).toEqual({
      kind: "compile",
      input: { kind: "stdin", explicit: false },
      output: { kind: "stdout" },
      language: "rules",
    });
  });

  it("reads --input in all supported spellings", () => {
    for (const argv of [
      ["-i", "rules.ward"],
      ["-irules.ward"],
      ["--input", "rules.ward"],
      ["--input=rules.ward"],
    ]) {
      expect(expectOk(argv)).toMatchObject({
        kind: "compile",
        input: { kind: "file", path: "rules.ward" },
      });
    }
  });

  it("reads --string in all supported spellings", () => {
    for (const argv of [
      ["-s", "type X = any"],
      ["-stype X = any"],
      ["--string", "type X = any"],
      ["--string=type X = any"],
    ]) {
      expect(expectOk(argv)).toMatchObject({
        kind: "compile",
        input: { kind: "string", value: "type X = any" },
      });
    }
  });

  it("treats - as stdin and stdout", () => {
    expect(expectOk(["-i", "-"])).toMatchObject({ input: { kind: "stdin", explicit: true } });
    expect(expectOk(["-o", "-"])).toMatchObject({ output: { kind: "stdout" } });
  });

  it("reads --output and --lang", () => {
    expect(expectOk(["-o", "out.rules", "-l", "ts"])).toMatchObject({
      output: { kind: "file", path: "out.rules" },
      language: "typescript",
    });
    expect(expectOk(["--output=out.rules", "--language=typescript"])).toMatchObject({
      output: { kind: "file", path: "out.rules" },
      language: "typescript",
    });
    expect(expectOk(["-l", "rules"])).toMatchObject({ language: "rules" });
  });

  it("uses the last repeated value", () => {
    expect(expectOk(["-i", "a.ward", "-i", "b.ward"])).toMatchObject({
      input: { kind: "file", path: "b.ward" },
    });
    expect(expectOk(["-o", "a.rules", "-o", "b.rules"])).toMatchObject({
      output: { kind: "file", path: "b.rules" },
    });
    expect(expectOk(["-l", "ts", "-l", "rules"])).toMatchObject({ language: "rules" });
  });

  it("rejects --input together with --string", () => {
    expect(expectError(["-i", "a.ward", "-s", "x"])).toEqual({
      message: "`--input` and `--string` cannot be used together",
      usageHint: false,
    });
  });

  it("rejects unknown options with a usage hint", () => {
    expect(expectError(["--foo"])).toEqual({
      message: "unknown option `--foo`",
      usageHint: true,
    });
    expect(expectError(["-x"])).toEqual({
      message: "unknown option `-x`",
      usageHint: true,
    });
    expect(expectError(["-hV"])).toEqual({
      message: "unknown option `-hV`",
      usageHint: true,
    });
  });

  it("rejects positionals", () => {
    expect(expectError(["foo"])).toEqual({
      message: "unexpected argument `foo`",
      usageHint: false,
    });
    expect(expectError(["--", "foo"])).toEqual({
      message: "unexpected argument `foo`",
      usageHint: false,
    });
  });

  it("accepts -- with no positionals", () => {
    expect(expectOk(["--"])).toMatchObject({ kind: "compile" });
  });

  it("reports missing option values", () => {
    expect(expectError(["--input"])).toEqual({
      message: "option `--input` requires a value",
      usageHint: false,
    });
    expect(expectError(["-i"])).toEqual({
      message: "option `-i` requires a value",
      usageHint: false,
    });
  });

  it("rejects unknown languages", () => {
    expect(expectError(["-l", "x"])).toEqual({
      message: "unknown language `x`; expected `rules`, `typescript`, or `ts`",
      usageHint: false,
    });
  });

  it("returns help and version immediately", () => {
    expect(expectOk(["-h"])).toEqual({ kind: "help" });
    expect(expectOk(["--help"])).toEqual({ kind: "help" });
    expect(expectOk(["-V"])).toEqual({ kind: "version" });
    expect(expectOk(["--version"])).toEqual({ kind: "version" });
    expect(expectOk(["-h", "--foo"])).toEqual({ kind: "help" });
    expect(expectOk(["-V", "--foo"])).toEqual({ kind: "version" });
  });

  it("errors on an unknown option before help", () => {
    expect(expectError(["--foo", "-h"])).toEqual({
      message: "unknown option `--foo`",
      usageHint: true,
    });
  });

  it("errors on a conflict before help", () => {
    expect(expectError(["-i", "a.ward", "-s", "x", "-h"])).toEqual({
      message: "`--input` and `--string` cannot be used together",
      usageHint: false,
    });
    expect(expectOk(["-i", "a.ward", "-h", "-s", "x"])).toEqual({ kind: "help" });
  });
});
