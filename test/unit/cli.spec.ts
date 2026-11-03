import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";

import { afterEach, describe, expect, it } from "vitest";

import { run, type CompileFn, type RunIO } from "../../src/cli/main.js";
import type { File } from "../../src/core/ast.js";
import { InternalCompilerError, type Diagnostic } from "../../src/core/diagnostics.js";
import { VERSION } from "../../src/version.js";

const EMPTY_RULES = [
  "rules_version = '2';",
  "service cloud.firestore {",
  "  match /databases/{database}/documents {",
  "    ",
  "  }",
  "}",
].join("\n");

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "fireward-cli-"));
  tempDirs.push(dir);
  return dir;
}

function createIO(
  input = "",
  options: {
    stdinIsTTY?: boolean;
    stderrIsTTY?: boolean;
    cwd?: string;
    env?: NodeJS.ProcessEnv;
  } = {},
): { io: RunIO; captured: { stdout: string; stderr: string } } {
  const captured = { stdout: "", stderr: "" };
  const io: RunIO = {
    stdin: Readable.from(input === "" ? [] : [input]),
    stdout: {
      write(chunk: string) {
        captured.stdout += chunk;
        return true;
      },
    },
    stderr: {
      write(chunk: string) {
        captured.stderr += chunk;
        return true;
      },
    },
    stdinIsTTY: options.stdinIsTTY ?? false,
    stderrIsTTY: options.stderrIsTTY ?? false,
    ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
    ...(options.env === undefined ? {} : { env: options.env }),
  };

  return { io, captured };
}

describe("CLI input and output", () => {
  it("reads stdin and writes stdout by default", async () => {
    const { io, captured } = createIO("");

    const code = await run([], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe(EMPTY_RULES);
    expect(captured.stderr).toBe("");
  });

  it("reads --input", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "empty.ward"), "", "utf8");
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-i", "empty.ward"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe(EMPTY_RULES);
  });

  it("reads --string", async () => {
    const { io, captured } = createIO();

    const code = await run(["-s", ""], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe(EMPTY_RULES);
  });

  it("treats -i - as stdin and -o - as stdout", async () => {
    const { io, captured } = createIO("");

    const code = await run(["-i", "-", "-o", "-"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe(EMPTY_RULES);
  });

  it("decodes UTF-8 stdin across chunk boundaries", async () => {
    const bytes = Buffer.from("😀", "utf8");
    const captured = { stdout: "", stderr: "" };
    const io: RunIO = {
      stdin: Readable.from([bytes.subarray(0, 1), bytes.subarray(1)]),
      stdout: {
        write(chunk: string) {
          captured.stdout += chunk;
          return true;
        },
      },
      stderr: {
        write(chunk: string) {
          captured.stderr += chunk;
          return true;
        },
      },
      stdinIsTTY: false,
      stderrIsTTY: false,
    };

    const code = await run([], io);

    expect(code).toBe(1);
    expect(captured.stderr).toContain("😀");
  });

  it("reads stdin with -i - even when stdin is a TTY", async () => {
    const { io, captured } = createIO("", { stdinIsTTY: true });

    const code = await run(["-i", "-"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe(EMPTY_RULES);
  });

  it("writes --output and leaves stdout empty", async () => {
    const dir = await makeTempDir();
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-s", "", "-o", "out.rules"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe("");
    expect(await readFile(join(dir, "out.rules"), "utf8")).toBe(EMPTY_RULES);
  });

  it("generates TypeScript with --lang ts", async () => {
    const { io, captured } = createIO();

    const code = await run(["-s", "", "--lang=ts"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toContain(
      "export type FirewardTypes = FirewardInput | FirewardOutput;",
    );
  });
});

describe("CLI help and version", () => {
  it("prints help to stdout and exits 0", async () => {
    for (const flag of ["-h", "--help"]) {
      const { io, captured } = createIO();

      const code = await run([flag], io);

      expect(code).toBe(0);
      expect(captured.stdout).toContain("fireward [options]");
      expect(captured.stdout).toContain("fireward -i rules.ward > firestore.rules");
      expect(captured.stdout).toContain("70 internal compiler error");
      expect(captured.stderr).toBe("");
    }
  });

  it("ignores later arguments after help", async () => {
    const { io, captured } = createIO();

    const code = await run(["-h", "--foo"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toContain("fireward [options]");
    expect(captured.stderr).toBe("");
  });

  it("prints the bare package version and exits 0", async () => {
    for (const flag of ["-V", "--version"]) {
      const { io, captured } = createIO();

      const code = await run([flag], io);

      expect(code).toBe(0);
      expect(captured.stdout).toBe(`${VERSION}\n`);
      expect(captured.stderr).toBe("");
    }
  });
});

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

  it("rejects positional arguments with exit 2", async () => {
    const { io, captured } = createIO();

    const code = await run(["foo"], io);

    expect(code).toBe(2);
    expect(captured.stderr).toBe("error: unexpected argument `foo`\n");
  });

  it("rejects conflicting inputs with exit 2", async () => {
    const { io, captured } = createIO();

    const code = await run(["-i", "a.ward", "-s", "x"], io);

    expect(code).toBe(2);
    expect(captured.stderr).toBe("error: `--input` and `--string` cannot be used together\n");
  });

  it("rejects unknown languages with exit 2", async () => {
    const { io, captured } = createIO();

    const code = await run(["-l", "x"], io);

    expect(code).toBe(2);
    expect(captured.stderr).toBe(
      "error: unknown language `x`; expected `rules`, `typescript`, or `ts`\n",
    );
  });

  it("rejects TTY stdin with no input flag", async () => {
    const { io, captured } = createIO("", { stdinIsTTY: true });

    const code = await run([], io);

    expect(code).toBe(2);
    expect(captured.stderr).toBe(
      "error: no input; pipe a .ward file or use `--input`/`--string`\n",
    );
  });
});

describe("CLI I/O errors", () => {
  it("reports unreadable input and exits 2", async () => {
    const dir = await makeTempDir();
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-i", "missing.ward"], io);

    expect(code).toBe(2);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toMatch(
      /^error: could not read `missing\.ward`: ENOENT: no such file or directory\n$/,
    );
  });

  it("reports unwritable output and exits 2", async () => {
    const dir = await makeTempDir();
    await mkdir(join(dir, "out"));
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-s", "", "-o", "out"], io);

    expect(code).toBe(2);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toContain("error: could not write `out`:");
  });
});

describe("CLI diagnostic rendering", () => {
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
        "  = help: `T[n]` was the old fixed-length list syntax; `T[]` is an unvalidated list, and `[T, T, T]` is a tuple",
        "",
        "warning: `<string>` compiled with 1 warning",
        "",
      ].join("\n"),
    );
  });

  it("counts multiple errors and warnings in the summary", async () => {
    const { io, captured } = createIO();

    const code = await run(["-s", "type A = { x: string[3], y: Missing }"], io);

    expect(code).toBe(1);
    expect(captured.stderr).toContain("error: could not compile `<string>` (1 error, 1 warning)");
    expect(captured.stderr).toContain("note: no rules or types were written");
  });

  it("adds ANSI colour when stderr is a TTY", async () => {
    const { io, captured } = createIO("", { stderrIsTTY: true, env: {} });

    const code = await run(["-s", "???"], io);

    expect(code).toBe(1);
    expect(captured.stderr).toContain("\u001b[31m");
    expect(captured.stderr).toContain("\u001b[36m");
    expect(captured.stdout).toBe("");
  });

  it("respects NO_COLOR even on a TTY", async () => {
    for (const value of ["", "1"]) {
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

describe("CLI compile results", () => {
  it("writes validation warnings to stderr and exits 0", async () => {
    const { io, captured } = createIO();

    const code = await run(["-s", "type X = { a: string[3] }"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toContain("function is____X(data, prev)");
    expect(captured.stdout.endsWith("\n")).toBe(false);
    expect(captured.stderr).toContain("warning[FW301]: `string[3]` is deprecated");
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

  it("uses the input path as the diagnostic file name", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "broken.ward"), "???", "utf8");
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-i", "broken.ward"], io);

    expect(code).toBe(1);
    expect(captured.stderr).toContain("broken.ward:1:1");
    expect(captured.stderr).toContain("error: could not compile `broken.ward` (1 error)");
  });

  it("leaves the output file untouched on compile errors", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "out.rules"), "original", "utf8");
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-s", "???", "-o", "out.rules"], io);

    expect(code).toBe(1);
    expect(captured.stdout).toBe("");
    expect(await readFile(join(dir, "out.rules"), "utf8")).toBe("original");
  });

  it("writes output and exits 0 when there are only warnings", async () => {
    const ast: File = { kind: "file", declarations: [], span: { start: 0, end: 0 } };
    const warning: Diagnostic = {
      code: "FW301",
      severity: "warning",
      message: "`string[3]` is deprecated",
      span: { start: 0, end: 0 },
      fileName: "<string>",
    };
    const compileFn: CompileFn = () => ({ ast, diagnostics: [warning], output: "rules" });
    const { io, captured } = createIO();

    const code = await run(["-s", ""], io, { compile: compileFn });

    expect(code).toBe(0);
    expect(captured.stdout).toBe("rules");
    expect(captured.stderr).toContain("warning[FW301]: `string[3]` is deprecated");
  });

  it("writes --output and exits 0 when there are only warnings", async () => {
    const dir = await makeTempDir();
    const ast: File = { kind: "file", declarations: [], span: { start: 0, end: 0 } };
    const warning: Diagnostic = {
      code: "FW301",
      severity: "warning",
      message: "`string[3]` is deprecated",
      span: { start: 0, end: 0 },
      fileName: "<string>",
    };
    const compileFn: CompileFn = () => ({ ast, diagnostics: [warning], output: "rules" });
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-s", "", "-o", "out.rules"], io, { compile: compileFn });

    expect(code).toBe(0);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toContain("warning[FW301]: `string[3]` is deprecated");
    expect(await readFile(join(dir, "out.rules"), "utf8")).toBe("rules");
  });

  it("renders FW900 and exits 70 for internal errors", async () => {
    const compileFn: CompileFn = () => {
      throw new InternalCompilerError("boom");
    };
    const { io, captured } = createIO();

    const code = await run(["-s", ""], io, { compile: compileFn });

    expect(code).toBe(70);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toContain("error[FW900]: internal compiler error");
    expect(captured.stderr).toContain("this is a bug; please report it");
  });
});
