#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { compile, type CompileResult, type Language } from "../core/compile.js";
import { VERSION } from "../version.js";
import { parseArgs, type ArgsError, type Input } from "./args.js";
import { HELP_TEXT, renderDiagnostics, renderInternalError } from "./render.js";

export type CompileFn = (
  source: string,
  options: { language: Language; fileName?: string },
) => CompileResult;

export type RunIO = {
  stdin: AsyncIterable<string | Uint8Array>;
  stdout: { write(chunk: string): unknown };
  stderr: { write(chunk: string): unknown };
  stdinIsTTY?: boolean;
  stderrIsTTY?: boolean;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
};

export type RunDeps = {
  compile?: CompileFn;
};

type LoadedInput = { ok: true; source: string; fileName: string } | { ok: false; message: string };

/**
 * Run the CLI with injected streams. Returns the process exit code.
 *
 * `deps.compile` is a seam for testing the FW900 path; production calls use the
 * real compiler.
 */
export async function run(argv: readonly string[], io: RunIO, deps: RunDeps = {}): Promise<number> {
  const parsed = parseArgs(argv);

  if (!parsed.ok) {
    writeUsageError(io, parsed.error);
    return 2;
  }

  const args = parsed.args;

  if (args.kind === "help") {
    io.stdout.write(HELP_TEXT);
    return 0;
  }

  if (args.kind === "version") {
    io.stdout.write(`${VERSION}\n`);
    return 0;
  }

  const input = await loadInput(args.input, io);
  if (!input.ok) {
    io.stderr.write(`error: ${input.message}\n`);
    return 2;
  }

  const compileFn = deps.compile ?? compile;
  let result: CompileResult;

  try {
    result = compileFn(input.source, {
      language: args.language,
      fileName: input.fileName,
    });
  } catch {
    writeInternalError(io);
    return 70;
  }

  if (result.diagnostics.length > 0) {
    io.stderr.write(
      `${renderDiagnostics(input.fileName, result.diagnostics, input.source, {
        color: colorEnabled(io),
      })}\n`,
    );
  }

  if (result.diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    return 1;
  }

  if (result.output === undefined) {
    writeInternalError(io);
    return 70;
  }

  if (args.output.kind === "stdout") {
    io.stdout.write(result.output);
    return 0;
  }

  try {
    await writeAtomic(resolve(workingDirectory(io), args.output.path), result.output);
  } catch (error) {
    io.stderr.write(`error: could not write \`${args.output.path}\`: ${formatIoError(error)}\n`);
    return 2;
  }

  return 0;
}

export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<number> {
  process.stdout.on("error", handleStreamError);
  process.stderr.on("error", handleStreamError);

  return run(argv, {
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
    stdinIsTTY: process.stdin.isTTY === true,
    stderrIsTTY: process.stderr.isTTY === true,
    cwd: process.cwd(),
    env: process.env,
  });
}

async function loadInput(input: Input, io: RunIO): Promise<LoadedInput> {
  if (input.kind === "string") {
    return { ok: true, source: input.value, fileName: "<string>" };
  }

  if (input.kind === "file") {
    try {
      const source = await readFile(resolve(workingDirectory(io), input.path), "utf8");
      return { ok: true, source, fileName: input.path };
    } catch (error) {
      return { ok: false, message: `could not read \`${input.path}\`: ${formatIoError(error)}` };
    }
  }

  if (!input.explicit && io.stdinIsTTY === true) {
    return {
      ok: false,
      message: "no input; pipe a .ward file or use `--input`/`--string`",
    };
  }

  try {
    return { ok: true, source: await readStdin(io.stdin), fileName: "<stdin>" };
  } catch (error) {
    return { ok: false, message: `could not read \`<stdin>\`: ${formatIoError(error)}` };
  }
}

async function readStdin(stdin: AsyncIterable<string | Uint8Array>): Promise<string> {
  const chunks: Uint8Array[] = [];

  for await (const chunk of stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk);
  }

  return Buffer.concat(chunks).toString("utf8");
}

async function writeAtomic(path: string, data: string): Promise<void> {
  const directory = dirname(path);
  const temporary = join(directory, `.${basename(path)}.${randomUUID()}.tmp`);

  try {
    await writeFile(temporary, data, "utf8");
    await rename(temporary, path);
  } catch (error) {
    try {
      await unlink(temporary);
    } catch {
      // The temporary file may not exist; the original error is the useful one.
    }
    throw error;
  }
}

function writeUsageError(io: RunIO, error: ArgsError): void {
  io.stderr.write(`error: ${error.message}\n`);

  if (error.usageHint) {
    io.stderr.write("Run `fireward --help` for usage.\n");
  }
}

function writeInternalError(io: RunIO): void {
  io.stderr.write(`${renderInternalError({ color: colorEnabled(io) })}\n`);
}

function workingDirectory(io: RunIO): string {
  return io.cwd ?? process.cwd();
}

function colorEnabled(io: RunIO): boolean {
  const env = io.env ?? process.env;
  return io.stderrIsTTY === true && env.NO_COLOR === undefined;
}

function formatIoError(error: unknown): string {
  if (error instanceof Error) {
    const syscall = (error as NodeJS.ErrnoException).syscall;

    if (syscall !== undefined) {
      const separator = `, ${syscall}`;
      const index = error.message.indexOf(separator);

      if (index !== -1) {
        return error.message.slice(0, index);
      }
    }

    return error.message.replace(
      /, (open|read|write|rename|unlink|stat|lstat|mkdir|readdir|scandir|access|realpath|mkdtemp|rmdir|copyfile|cp|rm|chmod|chown|utimes|truncate|ftruncate|fsync|fdatasync|link|symlink|readlink)( .*)?$/,
      "",
    );
  }

  return String(error);
}

function handleStreamError(error: Error): void {
  if ((error as NodeJS.ErrnoException).code !== "EPIPE") {
    throw error;
  }
}

function isEntryPoint(): boolean {
  const entry = process.argv[1];

  if (entry === undefined) {
    return false;
  }

  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  try {
    process.exitCode = await main();
  } catch {
    const color = process.stderr.isTTY === true && process.env.NO_COLOR === undefined;
    process.stderr.write(`${renderInternalError({ color })}\n`);
    process.exitCode = 70;
  }
}
