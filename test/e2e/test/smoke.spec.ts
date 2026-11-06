import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { compile } from "../../../src/index.js";
import { adaptVendoredSource, compileRules, getRules } from "../util/rules.js";

const smokePath = fileURLToPath(
  new URL("../../backwards-compatibility/fixtures/upstream/smoke-test.ward", import.meta.url),
);
const arraysAndTuplesPath = fileURLToPath(
  new URL("../wards/arraysAndTuples.ward", import.meta.url),
);

describe("smoke corpus", () => {
  const source = readFileSync(smokePath, "utf8");

  it("compiles to rules with zero diagnostics", () => {
    const result = compile(source, { language: "rules", fileName: "smoke-test.ward" });

    expect(result.diagnostics).toEqual([]);
    expect(result.output).toBeDefined();
    expect(result.output).toContain("service cloud.firestore");
  });

  it("compiles to TypeScript with zero diagnostics", () => {
    const result = compile(source, { language: "typescript", fileName: "smoke-test.ward" });

    expect(result.diagnostics).toEqual([]);
    expect(result.output).toBeDefined();
    expect(result.output).toContain("export type FirewardTypes");
  });
});

describe("arraysAndTuples FW203 adaptation", () => {
  it("keeps the vendored fixture byte-for-byte and pins the four FW203 errors", () => {
    const source = readFileSync(arraysAndTuplesPath, "utf8");
    const result = compile(source, { language: "rules", fileName: "arraysAndTuples.ward" });
    const readWriteErrors = result.diagnostics.filter(
      (diagnostic) => diagnostic.severity === "error" && diagnostic.code === "FW203",
    );

    expect(readWriteErrors).toHaveLength(4);
  });

  it("splits only the four typed read/write directives in the derived source", () => {
    const source = readFileSync(arraysAndTuplesPath, "utf8");
    const derived = adaptVendoredSource("arraysAndTuples", source);

    expect(derived.match(/allow read: true;/g)).toHaveLength(4);
    expect(derived.match(/allow write: true;/g)).toHaveLength(4);
    expect(derived).not.toContain("allow read, write");
  });

  it("compiles the derived source to rules without errors", () => {
    const rules = getRules("arraysAndTuples");

    // The write side keeps the typed-path augmentation; this is the behaviour
    // the upstream spec exercises. The read side is untyped by design (D25).
    expect(rules).toContain("is______PathType");
  });

  it("throws a rendered diagnostic report when compilation fails", () => {
    const source = readFileSync(arraysAndTuplesPath, "utf8");

    expect(() => compileRules("arraysAndTuples", source)).toThrow(/FW203/);
    expect(() => compileRules("arraysAndTuples", source)).toThrow(/arraysAndTuples\.ward/);
  });
});
