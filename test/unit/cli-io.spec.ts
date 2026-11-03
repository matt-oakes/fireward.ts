import { chmod, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { run, type CompileFn } from "../../src/cli/main.js";
import type { File } from "../../src/core/ast.js";
import { InternalCompilerError } from "../../src/core/diagnostics.js";
import { cleanupTempDirs, createIO, EMPTY_RULES, makeTempDir } from "../helpers/cli.js";

afterEach(cleanupTempDirs);

const EMPTY_AST: File = { kind: "file", declarations: [], span: { start: 0, end: 0 } };

async function temporaryFiles(dir: string, target: string): Promise<string[]> {
  const entries = await readdir(dir);
  return entries.filter((entry) => entry.startsWith(`.${target}.`) && entry.endsWith(".tmp"));
}

describe("CLI input", () => {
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
    expect(captured.stderr).toBe("");
  });

  it("writes -s output to stdout with -o -", async () => {
    const { io, captured } = createIO();

    const code = await run(["-s", "", "-o", "-"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe(EMPTY_RULES);
  });

  it("reads -i - and writes a file", async () => {
    const dir = await makeTempDir();
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-i", "-", "-o", "out.rules"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe("");
    expect(await readFile(join(dir, "out.rules"), "utf8")).toBe(EMPTY_RULES);
  });

  it("reads stdin with -i - even when stdin is a TTY", async () => {
    const { io, captured } = createIO("", { stdinIsTTY: true });

    const code = await run(["-i", "-"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe(EMPTY_RULES);
  });

  it("does not read a literal file named -", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "-"), "???", "utf8");
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-i", "-"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe(EMPTY_RULES);
    expect(captured.stderr).toBe("");
  });

  it("does not write a literal file named - for -o -", async () => {
    const dir = await makeTempDir();
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-s", "", "-o", "-"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe(EMPTY_RULES);
    await expect(readFile(join(dir, "-"), "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("reads --string and --input on a TTY", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "empty.ward"), "", "utf8");

    for (const argv of [
      ["-s", ""],
      ["-i", "empty.ward"],
    ]) {
      const { io, captured } = createIO("", { cwd: dir, stdinIsTTY: true });

      const code = await run(argv, io);

      expect(code).toBe(0);
      expect(captured.stdout).toBe(EMPTY_RULES);
    }
  });

  it("rejects TTY stdin with no input flag", async () => {
    const { io, captured } = createIO("", { stdinIsTTY: true });

    const code = await run([], io);

    expect(code).toBe(2);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe(
      "error: no input; pipe a .ward file or use `--input`/`--string`\n",
    );
  });

  it("decodes UTF-8 stdin across chunk boundaries", async () => {
    const bytes = Buffer.from("😀", "utf8");
    const { io, captured } = createIO([bytes.subarray(0, 1), bytes.subarray(1)]);

    const code = await run([], io);

    expect(code).toBe(1);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toContain("😀");
  });

  it("reports a stdin read failure and exits 2", async () => {
    const { io, captured } = createIO();
    io.stdin = {
      [Symbol.asyncIterator]() {
        return {
          next() {
            return Promise.reject(new Error("boom"));
          },
        };
      },
    };

    const code = await run([], io);

    expect(code).toBe(2);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe("error: could not read `<stdin>`: boom\n");
  });

  it("accepts CRLF input and emits LF-only output", async () => {
    const lf = createIO("type X = { a: string[3] }\n");
    const crlf = createIO("type X = { a: string[3] }\r\n");

    const lfCode = await run([], lf.io);
    const crlfCode = await run([], crlf.io);

    expect(lfCode).toBe(0);
    expect(crlfCode).toBe(0);
    expect(crlf.captured.stdout).toBe(lf.captured.stdout);
    expect(crlf.captured.stdout).not.toContain("\r");
    expect(crlf.captured.stderr).not.toContain("\r");
  });

  it("accepts CRLF in --input files", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "crlf.ward"), "type X = { a: string[3] }\r\n", "utf8");
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-i", "crlf.ward"], io);

    expect(code).toBe(0);
    expect(captured.stdout).not.toContain("\r");
  });
});

describe("CLI output", () => {
  it("writes --output and leaves stdout empty", async () => {
    const dir = await makeTempDir();
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-s", "", "-o", "out.rules"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe("");
    expect(await readFile(join(dir, "out.rules"), "utf8")).toBe(EMPTY_RULES);
  });

  it("writes generated rules without a trailing newline", async () => {
    const { io, captured } = createIO();

    const code = await run(["-s", ""], io);

    expect(code).toBe(0);
    expect(captured.stdout.endsWith("\n")).toBe(false);
    expect(captured.stdout.endsWith("}")).toBe(true);
  });

  it("writes exactly the generated string, including any trailing newlines", async () => {
    for (const output of ["exact", "exact\n", "exact\n\n", ""]) {
      const compileFn: CompileFn = () => ({ ast: EMPTY_AST, diagnostics: [], output });
      const { io, captured } = createIO();

      const code = await run(["-s", ""], io, { compile: compileFn });

      expect(code).toBe(0);
      expect(captured.stdout).toBe(output);
    }
  });

  it("writes exactly the generated string to --output", async () => {
    const dir = await makeTempDir();
    const compileFn: CompileFn = () => ({
      ast: EMPTY_AST,
      diagnostics: [],
      output: "exact\n\n",
    });
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-s", "", "-o", "out.rules"], io, { compile: compileFn });

    expect(code).toBe(0);
    expect(captured.stdout).toBe("");
    expect(await readFile(join(dir, "out.rules"), "utf8")).toBe("exact\n\n");
  });

  it("generates TypeScript with --lang ts", async () => {
    const { io, captured } = createIO();

    const code = await run(["-s", "", "--lang=ts"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toContain(
      "export type FirewardTypes = FirewardInput | FirewardOutput;",
    );
  });

  it("generates TypeScript with the --language alias", async () => {
    const { io, captured } = createIO();

    const code = await run(["-s", "", "--language=typescript"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toContain(
      "export type FirewardTypes = FirewardInput | FirewardOutput;",
    );
  });

  it("generates TypeScript with -l typescript", async () => {
    const { io, captured } = createIO();

    const code = await run(["-s", "", "-l", "typescript"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toContain(
      "export type FirewardTypes = FirewardInput | FirewardOutput;",
    );
  });
});

describe("CLI last-wins", () => {
  it("uses the last input", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "empty.ward"), "", "utf8");
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-i", "missing.ward", "-i", "empty.ward"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe(EMPTY_RULES);
    expect(captured.stderr).toBe("");
  });

  it("uses the last string", async () => {
    const { io, captured } = createIO();

    const code = await run(["-s", "???", "-s", ""], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe(EMPTY_RULES);
  });

  it("uses the last language", async () => {
    const { io, captured } = createIO();

    const code = await run(["-l", "ts", "-l", "rules"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe(EMPTY_RULES);
  });

  it("uses the last output", async () => {
    const dir = await makeTempDir();
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-s", "", "-o", "missing/out.rules", "-o", "out.rules"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe("");
    expect(await readFile(join(dir, "out.rules"), "utf8")).toBe(EMPTY_RULES);
  });

  it("lets the last output choose stdout", async () => {
    const dir = await makeTempDir();
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-s", "", "-o", "out.rules", "-o", "-"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe(EMPTY_RULES);
    await expect(readFile(join(dir, "out.rules"), "utf8")).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
});

describe("CLI atomic writes", () => {
  it("replaces an existing output file", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "out.rules"), "original", "utf8");
    const { io } = createIO("", { cwd: dir });

    const code = await run(["-s", "", "-o", "out.rules"], io);

    expect(code).toBe(0);
    expect(await readFile(join(dir, "out.rules"), "utf8")).toBe(EMPTY_RULES);
    expect(await temporaryFiles(dir, "out.rules")).toEqual([]);
  });

  it("compiles fully before opening the output file", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "out.rules"), "original", "utf8");
    let observed = "";
    const compileFn: CompileFn = () => {
      observed = readFileSync(join(dir, "out.rules"), "utf8");
      return { ast: EMPTY_AST, diagnostics: [], output: "generated" };
    };
    const { io } = createIO("", { cwd: dir });

    const code = await run(["-s", "", "-o", "out.rules"], io, { compile: compileFn });

    expect(code).toBe(0);
    expect(observed).toBe("original");
    expect(await readFile(join(dir, "out.rules"), "utf8")).toBe("generated");
  });

  it("leaves the output file untouched on compile errors", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "out.rules"), "original", "utf8");
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-s", "???", "-o", "out.rules"], io);

    expect(code).toBe(1);
    expect(captured.stdout).toBe("");
    expect(await readFile(join(dir, "out.rules"), "utf8")).toBe("original");
    expect(await temporaryFiles(dir, "out.rules")).toEqual([]);
  });

  it("does not create the output file on compile errors", async () => {
    const dir = await makeTempDir();
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-s", "???", "-o", "out.rules"], io);

    expect(code).toBe(1);
    expect(captured.stdout).toBe("");
    await expect(readFile(join(dir, "out.rules"), "utf8")).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("leaves the output file untouched on usage errors", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "out.rules"), "original", "utf8");
    const { io } = createIO("", { cwd: dir });

    const code = await run(["--foo", "-o", "out.rules"], io);

    expect(code).toBe(2);
    expect(await readFile(join(dir, "out.rules"), "utf8")).toBe("original");
    expect(await temporaryFiles(dir, "out.rules")).toEqual([]);
  });

  it("leaves the output file untouched when -o is parsed before a usage error", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "out.rules"), "original", "utf8");
    const { io } = createIO("", { cwd: dir });

    const code = await run(["-o", "out.rules", "--foo"], io);

    expect(code).toBe(2);
    expect(await readFile(join(dir, "out.rules"), "utf8")).toBe("original");
    expect(await temporaryFiles(dir, "out.rules")).toEqual([]);
  });

  it("leaves the output file untouched on read errors", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "out.rules"), "original", "utf8");
    const { io } = createIO("", { cwd: dir });

    const code = await run(["-i", "missing.ward", "-o", "out.rules"], io);

    expect(code).toBe(2);
    expect(await readFile(join(dir, "out.rules"), "utf8")).toBe("original");
    expect(await temporaryFiles(dir, "out.rules")).toEqual([]);
  });

  it("leaves the output file untouched when -o is parsed before a read error", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "out.rules"), "original", "utf8");
    const { io } = createIO("", { cwd: dir });

    const code = await run(["-o", "out.rules", "-i", "missing.ward"], io);

    expect(code).toBe(2);
    expect(await readFile(join(dir, "out.rules"), "utf8")).toBe("original");
    expect(await temporaryFiles(dir, "out.rules")).toEqual([]);
  });

  it("leaves the output file untouched on internal errors", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "out.rules"), "original", "utf8");
    const compileFn: CompileFn = () => {
      throw new InternalCompilerError("boom");
    };
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-s", "", "-o", "out.rules"], io, { compile: compileFn });

    expect(code).toBe(70);
    expect(captured.stdout).toBe("");
    expect(await readFile(join(dir, "out.rules"), "utf8")).toBe("original");
    expect(await temporaryFiles(dir, "out.rules")).toEqual([]);
  });

  it("cleans up the temporary file when the rename fails", async () => {
    const dir = await makeTempDir();
    await mkdir(join(dir, "out.rules"));
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-s", "", "-o", "out.rules"], io);

    expect(code).toBe(2);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toMatch(
      /^error: could not write `out\.rules`: EISDIR: illegal operation on a directory\n$/,
    );
    expect(await temporaryFiles(dir, "out.rules")).toEqual([]);
  });

  it("keeps warnings on stderr when the write fails", async () => {
    const dir = await makeTempDir();
    await mkdir(join(dir, "out.rules"));
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-s", "type X = { a: string[3] }", "-o", "out.rules"], io);

    expect(code).toBe(2);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toContain("warning[FW301]: `string[3]` is deprecated");
    expect(captured.stderr).toContain(
      "error: could not write `out.rules`: EISDIR: illegal operation on a directory",
    );
  });

  it.skipIf(process.getuid?.() === 0)(
    "leaves an existing output file untouched when the write fails",
    async () => {
      const dir = await makeTempDir();
      const readonly = join(dir, "readonly");
      await mkdir(readonly);
      await writeFile(join(readonly, "out.rules"), "original", "utf8");
      await chmod(readonly, 0o500);

      try {
        const { io, captured } = createIO("", { cwd: dir });

        const code = await run(["-s", "", "-o", "readonly/out.rules"], io);

        expect(code).toBe(2);
        expect(captured.stdout).toBe("");
        expect(captured.stderr).toBe(
          "error: could not write `readonly/out.rules`: EACCES: permission denied\n",
        );
        expect(await readFile(join(readonly, "out.rules"), "utf8")).toBe("original");
        expect(await temporaryFiles(readonly, "out.rules")).toEqual([]);
      } finally {
        await chmod(readonly, 0o700);
      }
    },
  );
});

describe("CLI I/O errors", () => {
  it("reports an unreadable input file and exits 2", async () => {
    const dir = await makeTempDir();
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-i", "missing.ward"], io);

    expect(code).toBe(2);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe(
      "error: could not read `missing.ward`: ENOENT: no such file or directory\n",
    );
  });

  it("reports a directory used as input and exits 2", async () => {
    const dir = await makeTempDir();
    await mkdir(join(dir, "somedir"));
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-i", "somedir"], io);

    expect(code).toBe(2);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe(
      "error: could not read `somedir`: EISDIR: illegal operation on a directory\n",
    );
  });

  it.skipIf(process.getuid?.() === 0)("reports a permission-denied input and exits 2", async () => {
    const dir = await makeTempDir();
    const file = join(dir, "secret.ward");
    await writeFile(file, "", "utf8");
    await chmod(file, 0o000);

    try {
      const { io, captured } = createIO("", { cwd: dir });

      const code = await run(["-i", "secret.ward"], io);

      expect(code).toBe(2);
      expect(captured.stdout).toBe("");
      expect(captured.stderr).toBe(
        "error: could not read `secret.ward`: EACCES: permission denied\n",
      );
    } finally {
      await chmod(file, 0o600);
    }
  });

  it("reports a path through a regular file and exits 2", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, "file"), "", "utf8");
    const { io, captured } = createIO("", { cwd: dir });

    const readCode = await run(["-i", "file/child"], io);
    expect(readCode).toBe(2);
    expect(captured.stderr).toBe("error: could not read `file/child`: ENOTDIR: not a directory\n");

    const write = createIO("", { cwd: dir });
    const writeCode = await run(["-s", "", "-o", "file/child"], write.io);
    expect(writeCode).toBe(2);
    expect(write.captured.stderr).toBe(
      "error: could not write `file/child`: ENOTDIR: not a directory\n",
    );
  });

  it("reports an unwritable output path and exits 2", async () => {
    const dir = await makeTempDir();
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-s", "", "-o", "missing/out.rules"], io);

    expect(code).toBe(2);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe(
      "error: could not write `missing/out.rules`: ENOENT: no such file or directory\n",
    );
  });

  it("reports a directory used as output and exits 2", async () => {
    const dir = await makeTempDir();
    await mkdir(join(dir, "out"));
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-s", "", "-o", "out"], io);

    expect(code).toBe(2);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe(
      "error: could not write `out`: EISDIR: illegal operation on a directory\n",
    );
  });

  it.skipIf(process.getuid?.() === 0)(
    "reports a permission-denied output and exits 2",
    async () => {
      const dir = await makeTempDir();
      const readonly = join(dir, "readonly");
      await mkdir(readonly);
      await chmod(readonly, 0o500);

      try {
        const { io, captured } = createIO("", { cwd: dir });

        const code = await run(["-s", "", "-o", "readonly/out.rules"], io);

        expect(code).toBe(2);
        expect(captured.stdout).toBe("");
        expect(captured.stderr).toBe(
          "error: could not write `readonly/out.rules`: EACCES: permission denied\n",
        );
      } finally {
        await chmod(readonly, 0o700);
      }
    },
  );
});
