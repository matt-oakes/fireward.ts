import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { run, type CompileFn } from "../../src/cli/main.js";
import type { File } from "../../src/core/ast.js";
import { InternalCompilerError } from "../../src/core/diagnostics.js";
import { cleanupTempDirs, createIO, makeTempDir } from "../helpers/cli.js";

afterEach(cleanupTempDirs);

const EMPTY_AST: File = { kind: "file", declarations: [], span: { start: 0, end: 0 } };

const FW900 = [
  "error[FW900]: internal compiler error",
  "  = help: this is a bug; please report it at https://github.com/matt-oakes/fireward.ts/issues",
  "",
].join("\n");

describe("CLI internal errors", () => {
  it("renders FW900 and exits 70 for InternalCompilerError", async () => {
    const compileFn: CompileFn = () => {
      throw new InternalCompilerError("boom");
    };
    const { io, captured } = createIO();

    const code = await run(["-s", ""], io, { compile: compileFn });

    expect(code).toBe(70);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe(FW900);
  });

  it("renders FW900 and exits 70 for unexpected thrown errors", async () => {
    const compileFn: CompileFn = () => {
      throw new Error("boom");
    };
    const { io, captured } = createIO();

    const code = await run(["-s", ""], io, { compile: compileFn });

    expect(code).toBe(70);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe(FW900);
    expect(captured.stderr).not.toContain("boom");
    expect(captured.stderr).not.toContain("\n    at ");
  });

  it("renders FW900 and exits 70 when a successful compile has no output", async () => {
    const compileFn: CompileFn = () => ({ ast: EMPTY_AST, diagnostics: [] });
    const { io, captured } = createIO();

    const code = await run(["-s", ""], io, { compile: compileFn });

    expect(code).toBe(70);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe(FW900);
  });

  it("leaves the output file untouched", async () => {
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
  });

  it("colours FW900 only on a TTY without NO_COLOR", async () => {
    const compileFn: CompileFn = () => {
      throw new InternalCompilerError("boom");
    };

    const coloured = createIO("", { stderrIsTTY: true, env: {} });
    const plain = createIO("", { stderrIsTTY: true, env: { NO_COLOR: "1" } });

    expect(await run(["-s", ""], coloured.io, { compile: compileFn })).toBe(70);
    expect(coloured.captured.stderr).toContain("\u001b[31m");
    expect(await run(["-s", ""], plain.io, { compile: compileFn })).toBe(70);
    expect(plain.captured.stderr).not.toContain("\u001b[");
  });

  it("does not write FW900 to stdout or -o", async () => {
    const dir = await makeTempDir();
    const compileFn: CompileFn = () => {
      throw new InternalCompilerError("boom");
    };
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-s", "", "-o", "out.rules"], io, { compile: compileFn });

    expect(code).toBe(70);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toContain("FW900");
    await expect(readFile(join(dir, "out.rules"), "utf8")).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
});
