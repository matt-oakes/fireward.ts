import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

import { compile, parse } from "../dist/index.mjs";

/**
 * Non-gating performance smoke for the 74 KB upstream corpus.
 *
 * CI asserts that the corpus compiles cleanly; timings are reported for humans
 * and are deliberately not compared against a threshold (spec §7.8).
 */

const ITERATIONS = 20;

const smokePath = fileURLToPath(
  new URL("../test/backwards-compatibility/fixtures/upstream/smoke-test.ward", import.meta.url),
);
const source = readFileSync(smokePath, "utf8");
const lineCount = source.split("\n").length - (source.endsWith("\n") ? 1 : 0);

function fail(label, diagnostics) {
  const errors = diagnostics.filter((diagnostic) => diagnostic.severity === "error");

  if (errors.length === 0) {
    return;
  }

  console.error(`${label} failed with ${errors.length} error${errors.length === 1 ? "" : "s"}`);

  for (const diagnostic of errors) {
    console.error(`  ${diagnostic.code}: ${diagnostic.message}`);
  }

  process.exit(1);
}

function check(label, result) {
  fail(label, result.diagnostics);

  if (result.output === undefined) {
    console.error(`${label} produced no output`);
    process.exit(1);
  }
}

function bench(label, run) {
  run(); // warm-up

  const samples = [];

  for (let index = 0; index < ITERATIONS; index += 1) {
    const start = performance.now();
    run();
    samples.push(performance.now() - start);
  }

  samples.sort((left, right) => left - right);

  const mean = samples.reduce((total, sample) => total + sample, 0) / samples.length;
  const median = samples[Math.floor(samples.length / 2)];
  const min = samples[0];
  const max = samples[samples.length - 1];

  console.log(
    `${label}: median ${median.toFixed(2)} ms, mean ${mean.toFixed(2)} ms, ` +
      `min ${min.toFixed(2)} ms, max ${max.toFixed(2)} ms (${ITERATIONS} runs)`,
  );
}

const parseResult = parse(source, { fileName: "smoke-test.ward" });
fail("parse", parseResult.diagnostics);

const rulesResult = compile(source, { language: "rules", fileName: "smoke-test.ward" });
check("rules compile", rulesResult);

const typescriptResult = compile(source, { language: "typescript", fileName: "smoke-test.ward" });
check("TypeScript compile", typescriptResult);

console.log(
  `smoke corpus: ${source.length} bytes, ${lineCount} lines; ` +
    "compiles to rules and TypeScript with zero errors",
);
bench("parse", () => parse(source, { fileName: "smoke-test.ward" }));
bench("rules compile", () => compile(source, { language: "rules", fileName: "smoke-test.ward" }));
bench("TypeScript compile", () =>
  compile(source, { language: "typescript", fileName: "smoke-test.ward" }));
