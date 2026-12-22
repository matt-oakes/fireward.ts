import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { VERSION } from "../../src/version.js";

const pkg = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
) as Record<string, unknown>;

describe("package metadata", () => {
  it("keeps the CLI version in sync with package.json", () => {
    expect(VERSION).toBe(pkg.version);
  });
});
