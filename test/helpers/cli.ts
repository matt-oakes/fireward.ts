import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";

import type { RunIO } from "../../src/cli/main.js";

export const EMPTY_RULES = [
  "rules_version = '2';",
  "service cloud.firestore {",
  "  match /databases/{database}/documents {",
  "    ",
  "  }",
  "}",
].join("\n");

export type Captured = {
  stdout: string;
  stderr: string;
};

export type IOOptions = {
  stdinIsTTY?: boolean;
  stderrIsTTY?: boolean;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
};

const tempDirs: string[] = [];

export async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "fireward-cli-"));
  tempDirs.push(dir);
  return dir;
}

export async function cleanupTempDirs(): Promise<void> {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
}

export function createIO(
  input: string | readonly (string | Uint8Array)[] = "",
  options: IOOptions = {},
): { io: RunIO; captured: Captured } {
  const captured: Captured = { stdout: "", stderr: "" };
  const chunks = typeof input === "string" ? (input === "" ? [] : [input]) : input;
  const io: RunIO = {
    stdin: Readable.from(chunks),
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
