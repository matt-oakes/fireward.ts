import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { run } from "../../src/cli/main.js";
import { cleanupTempDirs, createIO, makeTempDir } from "../helpers/cli.js";

afterEach(cleanupTempDirs);

describe("CLI usage errors", () => {
  it("rejects unknown options with exit 2", async () => {
    const { io, captured } = createIO();

    const code = await run(["--foo"], io);

    expect(code).toBe(2);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe(
      "error: unknown option `--foo`\nRun `fireward --help` for usage.\n",
    );
  });

  it("rejects clustering of no-argument flags with exit 2", async () => {
    const { io, captured } = createIO();

    const code = await run(["-hV"], io);

    expect(code).toBe(2);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe("error: unknown option `-hV`\nRun `fireward --help` for usage.\n");
  });

  it("rejects missing option values with exit 2", async () => {
    const { io, captured } = createIO();

    const code = await run(["--input"], io);

    expect(code).toBe(2);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe("error: option `--input` requires a value\n");
  });

  it("rejects positional arguments with exit 2", async () => {
    for (const argv of [["foo"], ["--", "foo"]]) {
      const { io, captured } = createIO();

      const code = await run(argv, io);

      expect(code).toBe(2);
      expect(captured.stdout).toBe("");
      expect(captured.stderr).toBe("error: unexpected argument `foo`\n");
    }
  });

  it("rejects conflicting inputs with exit 2", async () => {
    const { io, captured } = createIO();

    const code = await run(["-i", "a.ward", "-s", "x"], io);

    expect(code).toBe(2);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe("error: `--input` and `--string` cannot be used together\n");
  });

  it("rejects unknown languages with exit 2", async () => {
    const { io, captured } = createIO();

    const code = await run(["-l", "x"], io);

    expect(code).toBe(2);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe(
      "error: unknown language `x`; expected `rules`, `typescript`, or `ts`\n",
    );
  });

  it("does not accept a --color flag", async () => {
    for (const argv of [["--color"], ["--color=always"]]) {
      const { io, captured } = createIO();

      const code = await run(argv, io);

      expect(code).toBe(2);
      expect(captured.stdout).toBe("");
      expect(captured.stderr).toContain("error: unknown option `--color");
    }
  });
});

describe("CLI compile results", () => {
  it("writes the full rustc-style frame to stderr", async () => {
    const { io, captured } = createIO();

    const code = await run(["-s", "???"], io);

    expect(code).toBe(1);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe(
      [
        "error[FW202]: expected a top-level declaration",
        "  ┌─ <string>:1:1",
        "  │",
        "1 │ ???",
        "  │ ^ found `?`",
        "  │",
        "  = help: top-level declarations are `type`, `function`, `match`, and option variables; the `service cloud.firestore` wrapper is added automatically",
        "",
        "error: could not compile `<string>` (1 error)",
        "note: no rules or types were written",
        "",
      ].join("\n"),
    );
  });

  it("writes a warning frame and warning summary, then still writes output", async () => {
    const { io, captured } = createIO();

    const code = await run(["-s", "type X = { a: string[3] }"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toContain("function is____X(data, prev)");
    expect(captured.stdout.endsWith("\n")).toBe(false);
    expect(captured.stderr).toBe(
      [
        "warning[FW301]: `string[3]` is deprecated",
        "  ┌─ <string>:1:15",
        "  │",
        "1 │ type X = { a: string[3] }",
        "  │               ^^^^^^^^^ use a tuple: `[string, string, string]`",
        "  │",
        "  = note: in type `X` › field `a`",
        "  = help: `T[n]` was the old fixed-length list syntax; `T[]` is an unvalidated list, and `[T, T, T]` is a tuple",
        "",
        "warning: `<string>` compiled with 1 warning",
        "",
      ].join("\n"),
    );
  });

  it("exits 0 and writes only generated output on success", async () => {
    const { io, captured } = createIO();

    const code = await run(["-s", ""], io);

    expect(code).toBe(0);
    expect(captured.stderr).toBe("");
    expect(captured.stdout.startsWith("rules_version = '2';")).toBe(true);
  });

  it("writes validation warnings to stderr and exits 0", async () => {
    const { io, captured } = createIO();

    const code = await run(["-s", "type X = { a: string[3] }"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toContain("function is____X(data, prev)");
    expect(captured.stdout.endsWith("\n")).toBe(false);
    expect(captured.stderr).toContain("warning[FW301]: `string[3]` is deprecated");
    expect(captured.stderr).toContain("warning: `<string>` compiled with 1 warning");
    expect(captured.stderr).not.toContain("could not compile");
  });

  it("writes nothing for validation errors", async () => {
    const { io, captured } = createIO();

    const code = await run(["-s", "type X = { a: Missing }"], io);

    expect(code).toBe(1);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toContain("error[FW204]: unknown type `Missing`");
    expect(captured.stderr).toContain("error: could not compile `<string>` (1 error)");
    expect(captured.stderr).toContain("note: no rules or types were written");
  });

  it("reports compile errors on stderr and exits 1", async () => {
    const { io, captured } = createIO();

    const code = await run(["-s", "???"], io);

    expect(code).toBe(1);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toContain("error[FW202]: expected a top-level declaration");
    expect(captured.stderr).toContain("error: could not compile `<string>` (1 error)");
    expect(captured.stderr).toContain("note: no rules or types were written");
  });

  it("counts multiple errors and warnings in the summary", async () => {
    const { io, captured } = createIO();

    const code = await run(["-s", "type A = { x: string[3], y: Missing }"], io);

    expect(code).toBe(1);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toContain("error: could not compile `<string>` (1 error, 1 warning)");
    expect(captured.stderr).toContain("note: no rules or types were written");
  });

  it("uses the input path as the diagnostic file name", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "broken.ward"), "???", "utf8");
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-i", "broken.ward"], io);

    expect(code).toBe(1);
    expect(captured.stderr).toContain("broken.ward:1:1");
    expect(captured.stderr).toContain("error: could not compile `broken.ward` (1 error)");
  });

  it("uses <stdin> and <string> as display names", async () => {
    const stdin = createIO("???");
    const string = createIO();

    const stdinCode = await run([], stdin.io);
    const stringCode = await run(["-s", "???"], string.io);

    expect(stdinCode).toBe(1);
    expect(stdin.captured.stderr).toContain("┌─ <stdin>:1:1");
    expect(stringCode).toBe(1);
    expect(string.captured.stderr).toContain("┌─ <string>:1:1");
  });

  it("writes output and exits 0 when there are only warnings", async () => {
    const dir = await makeTempDir();
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-s", "type X = { a: string[3] }", "-o", "out.rules"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toContain("warning[FW301]: `string[3]` is deprecated");
    expect(await readFile(join(dir, "out.rules"), "utf8")).toContain(
      "function is____X(data, prev)",
    );
  });
});

describe("CLI colour", () => {
  it("adds ANSI colour when stderr is a TTY", async () => {
    const { io, captured } = createIO("", { stderrIsTTY: true, env: {} });

    const code = await run(["-s", "???"], io);

    expect(code).toBe(1);
    expect(captured.stderr).toContain("\u001b[31m");
    expect(captured.stderr).toContain("\u001b[36m");
    expect(captured.stdout).toBe("");
  });

  it("does not add colour when stderr is not a TTY", async () => {
    const { io, captured } = createIO("", { stderrIsTTY: false, env: {} });

    const code = await run(["-s", "???"], io);

    expect(code).toBe(1);
    expect(captured.stderr).not.toContain("\u001b[");
  });

  it("respects NO_COLOR even on a TTY", async () => {
    for (const value of ["", "1", "0"]) {
      const { io, captured } = createIO("", {
        stderrIsTTY: true,
        env: { NO_COLOR: value },
      });

      const code = await run(["-s", "???"], io);

      expect(code).toBe(1);
      expect(captured.stderr).not.toContain("\u001b[");
    }
  });

  it("never writes colour to stdout", async () => {
    const { io, captured } = createIO("", { stderrIsTTY: true, env: {} });

    const code = await run(["-s", "type X = { a: string[3] }"], io);

    expect(code).toBe(0);
    expect(captured.stderr).toContain("\u001b[33m");
    expect(captured.stdout).toContain("function is____X(data, prev)");
    expect(captured.stdout).not.toContain("\u001b[");
  });

  it("never writes colour to -o output", async () => {
    const dir = await makeTempDir();
    const { io, captured } = createIO("", {
      cwd: dir,
      stderrIsTTY: true,
      env: {},
    });

    const code = await run(["-s", "type X = { a: string[3] }", "-o", "out.rules"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toContain("\u001b[33m");
    expect(await readFile(join(dir, "out.rules"), "utf8")).not.toContain("\u001b[");
  });

  it("leaves -o untouched and stdout empty on coloured errors", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "out.rules"), "original", "utf8");
    const { io, captured } = createIO("", {
      cwd: dir,
      stderrIsTTY: true,
      env: {},
    });

    const code = await run(["-s", "???", "-o", "out.rules"], io);

    expect(code).toBe(1);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toContain("\u001b[31m");
    expect(await readFile(join(dir, "out.rules"), "utf8")).toBe("original");
  });
});
