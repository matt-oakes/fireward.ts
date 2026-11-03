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
    expect(expectOk(["-s", "a", "-s", "b"])).toMatchObject({
      input: { kind: "string", value: "b" },
    });
    expect(expectOk(["-o", "a.rules", "-o", "b.rules"])).toMatchObject({
      output: { kind: "file", path: "b.rules" },
    });
    expect(expectOk(["-l", "ts", "-l", "rules"])).toMatchObject({ language: "rules" });
  });

  it("uses the last repeated value across short and long spellings", () => {
    expect(expectOk(["-i", "a.ward", "--input", "b.ward"])).toMatchObject({
      input: { kind: "file", path: "b.ward" },
    });
    expect(expectOk(["--input=a.ward", "-ib.ward"])).toMatchObject({
      input: { kind: "file", path: "b.ward" },
    });
    expect(expectOk(["-s", "a", "--string=b"])).toMatchObject({
      input: { kind: "string", value: "b" },
    });
    expect(expectOk(["-o", "a.rules", "--output=b.rules"])).toMatchObject({
      output: { kind: "file", path: "b.rules" },
    });
    expect(expectOk(["--lang=ts", "--language=rules"])).toMatchObject({ language: "rules" });
    expect(expectOk(["-l", "typescript", "--lang", "ts"])).toMatchObject({
      language: "typescript",
    });
  });

  it("lets the last output spelling choose stdout or a file", () => {
    expect(expectOk(["-o", "-", "-o", "out.rules"])).toMatchObject({
      output: { kind: "file", path: "out.rules" },
    });
    expect(expectOk(["-o", "out.rules", "-o", "-"])).toMatchObject({ output: { kind: "stdout" } });
  });

  it("lets the last input spelling choose stdin or a file", () => {
    expect(expectOk(["-i", "-", "-i", "rules.ward"])).toMatchObject({
      input: { kind: "file", path: "rules.ward" },
    });
    expect(expectOk(["-i", "rules.ward", "-i", "-"])).toMatchObject({
      input: { kind: "stdin", explicit: true },
    });
  });

  it("accepts attached values for every short option", () => {
    expect(expectOk(["-irules.ward"])).toMatchObject({
      input: { kind: "file", path: "rules.ward" },
    });
    expect(expectOk(["-stype X = any"])).toMatchObject({
      input: { kind: "string", value: "type X = any" },
    });
    expect(expectOk(["-oout.rules"])).toMatchObject({
      output: { kind: "file", path: "out.rules" },
    });
    expect(expectOk(["-lts"])).toMatchObject({ language: "typescript" });
    expect(expectOk(["-lrules"])).toMatchObject({ language: "rules" });
    expect(expectOk(["-o-"])).toMatchObject({ output: { kind: "stdout" } });
  });

  it("accepts separate and equals values for every long option", () => {
    for (const argv of [
      ["--input", "rules.ward"],
      ["--input=rules.ward"],
      ["--string", "type X = any"],
      ["--string=type X = any"],
      ["--output", "out.rules"],
      ["--output=out.rules"],
      ["--lang", "ts"],
      ["--lang=ts"],
      ["--language", "typescript"],
      ["--language=typescript"],
    ]) {
      expect(expectOk(argv)).toMatchObject({ kind: "compile" });
    }
  });

  it("treats equals signs in short attached values literally", () => {
    expect(expectOk(["-i=file.ward"])).toMatchObject({
      input: { kind: "file", path: "=file.ward" },
    });
  });

  it("accepts an empty long equals value", () => {
    expect(expectOk(["--input="])).toMatchObject({
      input: { kind: "file", path: "" },
    });
    expect(expectOk(["--string="])).toMatchObject({
      input: { kind: "string", value: "" },
    });
  });

  it("consumes option-looking values for value options", () => {
    expect(expectOk(["-i", "-h"])).toMatchObject({
      input: { kind: "file", path: "-h" },
    });
    expect(expectOk(["--input", "--help"])).toMatchObject({
      input: { kind: "file", path: "--help" },
    });
    expect(expectOk(["-o", "-V"])).toMatchObject({
      output: { kind: "file", path: "-V" },
    });
    expect(expectOk(["-i", "--"])).toMatchObject({
      input: { kind: "file", path: "--" },
    });
  });

  it("rejects --input together with --string in either order", () => {
    expect(expectError(["-i", "a.ward", "-s", "x"])).toEqual({
      message: "`--input` and `--string` cannot be used together",
      usageHint: false,
    });
    expect(expectError(["-s", "x", "-i", "a.ward"])).toEqual({
      message: "`--input` and `--string` cannot be used together",
      usageHint: false,
    });
    expect(expectError(["--input=a.ward", "--string=x"])).toEqual({
      message: "`--input` and `--string` cannot be used together",
      usageHint: false,
    });
    expect(expectError(["-i", "a.ward", "-i", "b.ward", "-s", "x"])).toEqual({
      message: "`--input` and `--string` cannot be used together",
      usageHint: false,
    });
    expect(expectError(["-s", "x", "-s", "y", "-i", "a.ward"])).toEqual({
      message: "`--input` and `--string` cannot be used together",
      usageHint: false,
    });
  });

  it("rejects unknown options with a usage hint", () => {
    for (const argv of [
      ["--foo"],
      ["-x"],
      ["-hV"],
      ["-Vh"],
      ["-hi"],
      ["-hfoo"],
      ["--help=1"],
      ["--version=1"],
      ["--foo=bar"],
      ["-xfoo"],
    ]) {
      expect(expectError(argv)).toEqual({
        message: `unknown option \`${argv[0]}\``,
        usageHint: true,
      });
    }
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
    expect(expectError(["--", "-h"])).toEqual({
      message: "unexpected argument `-h`",
      usageHint: false,
    });
    expect(expectError(["--", "--foo"])).toEqual({
      message: "unexpected argument `--foo`",
      usageHint: false,
    });
    expect(expectError(["--", "--", "foo"])).toEqual({
      message: "unexpected argument `--`",
      usageHint: false,
    });
    expect(expectError(["-"])).toEqual({
      message: "unexpected argument `-`",
      usageHint: false,
    });
    expect(expectError([""])).toEqual({
      message: "unexpected argument ``",
      usageHint: false,
    });
    expect(expectError(["-i", "a.ward", "--", "foo"])).toEqual({
      message: "unexpected argument `foo`",
      usageHint: false,
    });
  });

  it("accepts -- with no positionals", () => {
    expect(expectOk(["--"])).toMatchObject({ kind: "compile" });
    expect(expectOk(["-i", "a.ward", "--"])).toMatchObject({
      kind: "compile",
      input: { kind: "file", path: "a.ward" },
    });
  });

  it("reports missing option values", () => {
    for (const argv of [
      ["--input"],
      ["--string"],
      ["--output"],
      ["--lang"],
      ["--language"],
      ["-i"],
      ["-s"],
      ["-o"],
      ["-l"],
    ]) {
      expect(expectError(argv)).toEqual({
        message: `option \`${argv[0]}\` requires a value`,
        usageHint: false,
      });
    }
  });

  it("rejects unknown languages", () => {
    for (const argv of [
      ["-l", "x"],
      ["-lx"],
      ["--lang", "x"],
      ["--lang=x"],
      ["--language", "x"],
      ["--language=x"],
    ]) {
      expect(expectError(argv)).toEqual({
        message: "unknown language `x`; expected `rules`, `typescript`, or `ts`",
        usageHint: false,
      });
    }
  });

  it("accepts exactly rules, typescript, and ts for -l", () => {
    expect(expectOk(["-l", "rules"])).toMatchObject({ language: "rules" });
    expect(expectOk(["-l", "typescript"])).toMatchObject({ language: "typescript" });
    expect(expectOk(["-l", "ts"])).toMatchObject({ language: "typescript" });
    expect(expectOk(["--lang", "rules"])).toMatchObject({ language: "rules" });
    expect(expectOk(["--language", "typescript"])).toMatchObject({ language: "typescript" });
  });

  it("rejects languages case-sensitively and empty languages", () => {
    for (const value of ["Rules", "TS", "TypeScript", " rules", "rules ", ""]) {
      expect(expectError(["-l", value])).toEqual({
        message: `unknown language \`${value}\`; expected \`rules\`, \`typescript\`, or \`ts\``,
        usageHint: false,
      });
    }
  });

  it("returns help and version immediately", () => {
    expect(expectOk(["-h"])).toEqual({ kind: "help" });
    expect(expectOk(["--help"])).toEqual({ kind: "help" });
    expect(expectOk(["-V"])).toEqual({ kind: "version" });
    expect(expectOk(["--version"])).toEqual({ kind: "version" });
    expect(expectOk(["-h", "--foo"])).toEqual({ kind: "help" });
    expect(expectOk(["-V", "--foo"])).toEqual({ kind: "version" });
    expect(expectOk(["-h", "-i"])).toEqual({ kind: "help" });
    expect(expectOk(["-V", "-l", "x"])).toEqual({ kind: "version" });
  });

  it("returns help and version after earlier valid options", () => {
    expect(expectOk(["-i", "a.ward", "-h"])).toEqual({ kind: "help" });
    expect(expectOk(["-i", "a.ward", "-V"])).toEqual({ kind: "version" });
    expect(expectOk(["-s", "x", "-o", "out.rules", "-h"])).toEqual({ kind: "help" });
    expect(expectOk(["-l", "ts", "-V"])).toEqual({ kind: "version" });
  });

  it("errors on an unknown option before help or version", () => {
    expect(expectError(["--foo", "-h"])).toEqual({
      message: "unknown option `--foo`",
      usageHint: true,
    });
    expect(expectError(["--foo", "-V"])).toEqual({
      message: "unknown option `--foo`",
      usageHint: true,
    });
  });

  it("errors on a positional before help or version", () => {
    expect(expectError(["foo", "-h"])).toEqual({
      message: "unexpected argument `foo`",
      usageHint: false,
    });
    expect(expectError(["foo", "-V"])).toEqual({
      message: "unexpected argument `foo`",
      usageHint: false,
    });
  });

  it("errors on an unknown language before help or version", () => {
    expect(expectError(["-l", "x", "-h"])).toEqual({
      message: "unknown language `x`; expected `rules`, `typescript`, or `ts`",
      usageHint: false,
    });
    expect(expectError(["-l", "x", "-V"])).toEqual({
      message: "unknown language `x`; expected `rules`, `typescript`, or `ts`",
      usageHint: false,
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
