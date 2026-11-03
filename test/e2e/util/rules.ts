import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { renderDiagnostics } from "../../../src/cli/render.js";
import { compile } from "../../../src/index.js";

const wardsDirectory = fileURLToPath(new URL("../wards/", import.meta.url));

/**
 * `arraysAndTuples.ward` is vendored byte-for-byte from upstream. Four typed
 * paths use `allow read, write`, which the rewrite rejects with FW203 (D14).
 * Upstream's suite only writes to those paths, so the harness compiles a
 * derived source with each directive split into a read and a write directive.
 * The write directive keeps the generated path type check; the read directive
 * is untyped. The vendored fixture itself is never modified (D25).
 */
const ADAPTED_WARD = "arraysAndTuples";
const TYPED_READ_WRITE = /\ballow\s+read\s*,\s*write\s*:\s*([^;\r\n]+);?/g;

export function adaptVendoredSource(name: string, source: string): string {
  if (name !== ADAPTED_WARD) {
    return source;
  }

  let replacements = 0;
  const derived = source.replace(TYPED_READ_WRITE, (_match, expression: string) => {
    replacements += 1;
    return `allow read: ${expression};\n  allow write: ${expression};`;
  });

  if (replacements !== 4) {
    throw new Error(
      `expected 4 typed read/write directives in ${ADAPTED_WARD}.ward, found ${replacements}; ` +
        "the vendored fixture or the FW203 adaptation changed",
    );
  }

  return derived;
}

/**
 * Compile `.ward` source to Firestore rules through the public `compile` API.
 * Throws a rendered diagnostic report if compilation fails.
 */
export function compileRules(name: string, source: string): string {
  const result = compile(source, { language: "rules", fileName: `${name}.ward` });
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");

  if (errors.length > 0 || result.output === undefined) {
    const rendered = renderDiagnostics(`${name}.ward`, result.diagnostics, source);
    throw new Error(
      `failed to compile ${name}.ward (${errors.length} error${errors.length === 1 ? "" : "s"}):\n` +
        (rendered === "" ? "no output was generated" : rendered),
    );
  }

  return result.output;
}

/**
 * Compile a vendored `.ward` fixture, applying the documented FW203
 * adaptation for `arraysAndTuples` (D25).
 */
export function getRules(name: string): string {
  const source = readFileSync(`${wardsDirectory}${name}.ward`, "utf8");
  return compileRules(name, adaptVendoredSource(name, source));
}
