import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const testDirectory = fileURLToPath(new URL(".", import.meta.url));
const upstreamFixtures = join(testDirectory, "fixtures", "upstream");
const e2eWards = join(testDirectory, "..", "e2e", "wards");

const upstreamExamples = [
  "array.ward",
  "complete.ward",
  "const.ward",
  "indent.ward",
  "integ.ward",
  "map.ward",
  "simple.ward",
  "small.ward",
  "smoke-test.ward",
];

const integrationWards = [
  "arraysAndTuples",
  "const",
  "expressions",
  "logic",
  "optionalTypes",
  "paths",
  "primitiveTypes",
  "simple",
  "validations",
];

function fileNames(directory: string): string[] {
  return readdirSync(directory).sort();
}

describe("vendored upstream fixtures", () => {
  it("contains the nine examples and the indent rules golden", () => {
    const files = fileNames(upstreamFixtures);

    expect(files).toHaveLength(10);
    expect(files).toEqual([...upstreamExamples, "indent.rules"].sort());
  });

  it("contains the nine integration wards and their TypeScript snapshots", () => {
    const files = fileNames(e2eWards);
    const expected = integrationWards.flatMap((name) => [`${name}.ts`, `${name}.ward`]).sort();

    expect(files).toHaveLength(18);
    expect(files).toEqual(expected);
  });

  it("ships the 74 KB smoke corpus intact", () => {
    const smokeTest = join(upstreamFixtures, "smoke-test.ward");

    // The upstream file is 74,882 bytes; pinning the exact size catches a
    // truncated or line-ending-normalised copy.
    expect(statSync(smokeTest).size).toBe(74_882);
  });

  it("does not vendor any Haskell source", () => {
    const haskellFiles = fileNames(upstreamFixtures).filter((name) => name.endsWith(".hs"));

    expect(haskellFiles).toEqual([]);
  });
});
