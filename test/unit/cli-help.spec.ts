import { readFile } from "node:fs/promises";

import { afterEach, describe, expect, it } from "vitest";

import { run } from "../../src/cli/main.js";
import { VERSION } from "../../src/version.js";
import { cleanupTempDirs, createIO, makeTempDir } from "../helpers/cli.js";

afterEach(cleanupTempDirs);

describe("CLI help", () => {
  it("prints help to stdout and exits 0", async () => {
    for (const flag of ["-h", "--help"]) {
      const { io, captured } = createIO();

      const code = await run([flag], io);

      expect(code).toBe(0);
      expect(captured.stderr).toBe("");
      expect(captured.stdout).toContain("fireward [options]");
    }
  });

  it("includes the flag table, exit codes, and both examples", async () => {
    const { io, captured } = createIO();

    const code = await run(["-h"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toContain("-i, --input FILE");
    expect(captured.stdout).toContain("-s, --string STRING");
    expect(captured.stdout).toContain("-o, --output FILE");
    expect(captured.stdout).toContain("-l, --lang LANG");
    expect(captured.stdout).toContain("--language LANG");
    expect(captured.stdout).toContain("-V, --version");
    expect(captured.stdout).toContain("-h, --help");
    expect(captured.stdout).toContain("0  success");
    expect(captured.stdout).toContain("1  compile errors");
    expect(captured.stdout).toContain("2  usage or I/O error");
    expect(captured.stdout).toContain("70 internal compiler error");
    expect(captured.stdout).toContain("fireward -i rules.ward > firestore.rules");
    expect(captured.stdout).toContain("fireward -i rules.ward --lang=typescript > types.ts");
  });

  it("ignores later arguments after help", async () => {
    for (const argv of [
      ["-h", "--foo"],
      ["-h", "-i"],
      ["-h", "-V"],
      ["--help", "foo"],
    ]) {
      const { io, captured } = createIO();

      const code = await run(argv, io);

      expect(code).toBe(0);
      expect(captured.stdout).toContain("fireward [options]");
      expect(captured.stderr).toBe("");
    }
  });

  it("does not read input or write output when help is reached", async () => {
    const dir = await makeTempDir();
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-i", "missing.ward", "-o", "out.rules", "-h"], io);

    expect(code).toBe(0);
    expect(captured.stderr).toBe("");
    await expect(readFile(`${dir}/out.rules`, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("errors on an unknown option before help", async () => {
    const { io, captured } = createIO();

    const code = await run(["--foo", "-h"], io);

    expect(code).toBe(2);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe(
      "error: unknown option `--foo`\nRun `fireward --help` for usage.\n",
    );
  });

  it("treats -h after -- as a positional", async () => {
    const { io, captured } = createIO();

    const code = await run(["--", "-h"], io);

    expect(code).toBe(2);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe("error: unexpected argument `-h`\n");
  });

  it("never colours help, even on a TTY", async () => {
    const { io, captured } = createIO("", { stderrIsTTY: true, env: {} });

    const code = await run(["-h"], io);

    expect(code).toBe(0);
    expect(captured.stdout).not.toContain("\u001b[");
    expect(captured.stderr).not.toContain("\u001b[");
  });
});

describe("CLI version", () => {
  it("prints the bare package version to stdout and exits 0", async () => {
    for (const flag of ["-V", "--version"]) {
      const { io, captured } = createIO();

      const code = await run([flag], io);

      expect(code).toBe(0);
      expect(captured.stdout).toBe(`${VERSION}\n`);
      expect(captured.stderr).toBe("");
    }
  });

  it("matches package.json", async () => {
    const pkg = JSON.parse(
      await readFile(new URL("../../package.json", import.meta.url), "utf8"),
    ) as { version: string };

    expect(VERSION).toBe(pkg.version);
  });

  it("ignores later arguments after version", async () => {
    for (const argv of [
      ["-V", "--foo"],
      ["-V", "-i"],
      ["-V", "-h"],
      ["--version", "foo"],
    ]) {
      const { io, captured } = createIO();

      const code = await run(argv, io);

      expect(code).toBe(0);
      expect(captured.stdout).toBe(`${VERSION}\n`);
      expect(captured.stderr).toBe("");
    }
  });

  it("does not read input or write output when version is reached", async () => {
    const dir = await makeTempDir();
    const { io, captured } = createIO("", { cwd: dir });

    const code = await run(["-i", "missing.ward", "-o", "out.rules", "-V"], io);

    expect(code).toBe(0);
    expect(captured.stdout).toBe(`${VERSION}\n`);
    expect(captured.stderr).toBe("");
    await expect(readFile(`${dir}/out.rules`, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("errors on an unknown option before version", async () => {
    const { io, captured } = createIO();

    const code = await run(["--foo", "-V"], io);

    expect(code).toBe(2);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe(
      "error: unknown option `--foo`\nRun `fireward --help` for usage.\n",
    );
  });

  it("treats -V after -- as a positional", async () => {
    const { io, captured } = createIO();

    const code = await run(["--", "-V"], io);

    expect(code).toBe(2);
    expect(captured.stdout).toBe("");
    expect(captured.stderr).toBe("error: unexpected argument `-V`\n");
  });
});
