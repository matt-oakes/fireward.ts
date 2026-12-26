#!/usr/bin/env node

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";

import { SHARED_FIXTURES, writeSyntheticFixtures } from "./corpus.mjs";
import { createRng, measureWorkload, runProcess, summarize } from "./measure.mjs";
import { resolveUpstreamBinary } from "./upstream.mjs";

const REWRITE_CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const REWRITE_ENTRY = fileURLToPath(new URL("../dist/index.mjs", import.meta.url));
const MAX_ITERATIONS = 10;
const MIN_ITERATIONS = 3;
const ADAPTIVE_BUDGET_MS = 10_000;
const DEFAULT_TIMEOUT_SECONDS = 120;
const IN_PROCESS_WARMUP = 1;
const IN_PROCESS_ITERATIONS = 5;
const SEED = 0x9e3779b9;

const TARGETS = [
  { name: "rules", args: [] },
  { name: "typescript", args: ["--lang=typescript"] },
];

const HELP = `Usage: node bench/run.mjs [options]

Compares the TypeScript rewrite's CLI against the original Haskell fireward CLI
for every fixture and output target. Reports results only; there is no pass/fail
gate.

Options:
  --upstream PATH    Use this fireward 2.0.19 binary instead of the cached download
                     (also respects FIREWARD_UPSTREAM)
  --iterations N     Use N timed iterations for every workload (default: adaptive 3..10)
  --warmup N         Use N warm-up runs for every workload (default: adaptive 1..2)
  --file PATH        Benchmark PATH (a .ward file) instead of the default corpus;
                     repeatable for multiple files
  --filter TEXT      Only benchmark fixtures whose name contains TEXT
  --timeout SECONDS  Abort a CLI invocation after SECONDS (default: 120)
  --json PATH        Write the full report, including raw samples, as JSON
  -h, --help         Show this help

Requires a built rewrite (pnpm build). The pinned upstream binary is downloaded
from the fireward 2.0.19 GitHub release on first use and verified by checksum.
On Apple Silicon macOS the x86_64 binary runs through Rosetta 2.`;

class UsageError extends Error {}

function parseArgs(argv) {
  const options = {
    help: false,
    upstream: undefined,
    iterations: undefined,
    warmup: undefined,
    files: [],
    filter: undefined,
    timeout: undefined,
    json: undefined,
  };

  function readValue(flag, inlineValue, index) {
    if (inlineValue !== undefined) {
      return { value: inlineValue, nextIndex: index };
    }

    const value = argv[index + 1];

    if (value === undefined) {
      throw new UsageError(`${flag} requires a value`);
    }

    return { value, nextIndex: index + 1 };
  }

  function parseInteger(flag, raw, minimum) {
    if (!/^\d+$/.test(raw)) {
      throw new UsageError(`${flag} must be a non-negative integer, got "${raw}"`);
    }

    const value = Number.parseInt(raw, 10);

    if (value < minimum) {
      throw new UsageError(`${flag} must be at least ${minimum}, got ${value}`);
    }

    return value;
  }

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (argument === "-h" || argument === "--help") {
      options.help = true;
      continue;
    }

    if (!argument.startsWith("--")) {
      throw new UsageError(`Unexpected argument: ${argument}`);
    }

    const equalsIndex = argument.indexOf("=");
    const flag = equalsIndex === -1 ? argument : argument.slice(0, equalsIndex);
    const inlineValue = equalsIndex === -1 ? undefined : argument.slice(equalsIndex + 1);

    switch (flag) {
      case "--upstream": {
        const { value, nextIndex } = readValue(flag, inlineValue, index);
        options.upstream = value;
        index = nextIndex;
        break;
      }
      case "--iterations": {
        const { value, nextIndex } = readValue(flag, inlineValue, index);
        options.iterations = parseInteger(flag, value, 1);
        index = nextIndex;
        break;
      }
      case "--warmup": {
        const { value, nextIndex } = readValue(flag, inlineValue, index);
        options.warmup = parseInteger(flag, value, 0);
        index = nextIndex;
        break;
      }
      case "--file": {
        const { value, nextIndex } = readValue(flag, inlineValue, index);
        options.files.push(value);
        index = nextIndex;
        break;
      }
      case "--filter": {
        const { value, nextIndex } = readValue(flag, inlineValue, index);
        options.filter = value;
        index = nextIndex;
        break;
      }
      case "--timeout": {
        const { value, nextIndex } = readValue(flag, inlineValue, index);
        options.timeout = parseInteger(flag, value, 1);
        index = nextIndex;
        break;
      }
      case "--json": {
        const { value, nextIndex } = readValue(flag, inlineValue, index);
        options.json = value;
        index = nextIndex;
        break;
      }
      default:
        throw new UsageError(`Unknown option: ${flag}`);
    }
  }

  return options;
}

function formatMs(value) {
  return value.toFixed(2);
}

function formatRatio(ratio) {
  return `${ratio < 0.01 ? ratio.toFixed(4) : ratio.toFixed(2)}x`;
}

function formatMetricGroup(metrics) {
  return (
    `${formatMs(metrics.medianMs)} / ${formatMs(metrics.p95Ms)} / ` +
    `${formatMs(metrics.minMs)} / ${formatMs(metrics.meanMs)} ± ${formatMs(metrics.stdDevMs)}`
  );
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  return `${(bytes / 1024).toFixed(1)} KB`;
}

function renderTable(headers, rows) {
  const widths = headers.map((header, column) =>
    Math.max(header.length, ...rows.map((row) => row[column].length)),
  );
  const formatRow = (cells) =>
    cells
      .map((cell, column) =>
        column === 0 || column === 1 ? cell.padEnd(widths[column]) : cell.padStart(widths[column]),
      )
      .join("  ");

  return [
    formatRow(headers),
    formatRow(widths.map((width) => "-".repeat(width))),
    ...rows.map(formatRow),
  ].join("\n");
}

function commandArgs(fixturePath, target) {
  return ["-i", fixturePath, ...target.args];
}

function describeFailureResult(label, result) {
  const stderr = result.stderr?.toString("utf8").trim() ?? "";
  const stdout = result.stdout?.toString("utf8").trim() ?? "";
  const output = stderr || stdout;
  const signal = result.signal ? ` (signal ${result.signal})` : "";

  return `${label} exited with status ${result.status}${signal}` + (output ? `:\n${output}` : "");
}

function runPreflight({ fixture, target, upstream, timeoutMs }) {
  const upstreamArgs = commandArgs(fixture.path, target);
  const rewriteArgs = [REWRITE_CLI, ...upstreamArgs];
  let upstreamResult;
  let rewriteResult;

  try {
    upstreamResult = runProcess({
      command: upstream.path,
      args: upstreamArgs,
      capture: true,
      timeoutMs,
    });
  } catch (error) {
    if (upstream.usesRosetta) {
      throw new Error(
        `${error.message}\n` +
          "Hint: the pinned macOS fireward binary is x86_64 and needs Rosetta 2 on Apple Silicon " +
          "(install with: softwareupdate --install-rosetta).",
      );
    }

    throw error;
  }

  rewriteResult = runProcess({
    command: process.execPath,
    args: rewriteArgs,
    capture: true,
    timeoutMs,
  });

  const label = `${fixture.name} [${target.name}]`;

  if (upstreamResult.status !== 0 || !upstreamResult.stdout || upstreamResult.stdout.length === 0) {
    throw new Error(
      `Upstream preflight failed for ${label}.\n` +
        describeFailureResult("fireward (upstream)", upstreamResult),
    );
  }

  if (rewriteResult.status !== 0 || !rewriteResult.stdout || rewriteResult.stdout.length === 0) {
    throw new Error(
      `Rewrite preflight failed for ${label}.\n` +
        describeFailureResult("fireward.ts (rewrite)", rewriteResult),
    );
  }

  return {
    outputMatches: upstreamResult.stdout.equals(rewriteResult.stdout),
    upstreamOutputBytes: upstreamResult.stdout.length,
    rewriteOutputBytes: rewriteResult.stdout.length,
    estimateMs: Math.max(upstreamResult.durationMs, rewriteResult.durationMs),
  };
}

function chooseRunCounts(estimateMs, options) {
  if (options.iterations !== undefined) {
    return {
      iterations: options.iterations,
      warmup: options.warmup ?? 2,
    };
  }

  const iterations = Math.min(
    MAX_ITERATIONS,
    Math.max(MIN_ITERATIONS, Math.floor(ADAPTIVE_BUDGET_MS / Math.max(estimateMs, 1))),
  );
  const warmup = options.warmup ?? (iterations <= 3 ? 1 : 2);

  return { iterations, warmup };
}

function timeInProcess(label, run) {
  for (let index = 0; index < IN_PROCESS_WARMUP; index += 1) {
    run();
  }

  const samples = [];

  for (let index = 0; index < IN_PROCESS_ITERATIONS; index += 1) {
    const start = performance.now();
    run();
    samples.push(performance.now() - start);
  }

  return { label, ...summarize(samples) };
}

function checkDiagnostics(label, diagnostics) {
  const errors = diagnostics.filter((diagnostic) => diagnostic.severity === "error");

  if (errors.length > 0) {
    const text = errors.map((error) => `${error.code}: ${error.message}`).join("; ");
    throw new Error(`${label} failed with error diagnostics: ${text}`);
  }
}

async function measureInProcess(fixtures) {
  if (!existsSync(REWRITE_ENTRY)) {
    throw new Error(`Rewrite library build not found: ${REWRITE_ENTRY}. Run pnpm build first.`);
  }

  const { compile, parse } = await import(pathToFileURL(REWRITE_ENTRY).href);
  const results = [];

  for (const fixture of fixtures) {
    const source = readFileSync(fixture.path, "utf8");
    const fileName = fixture.name;
    const options = { fileName };
    const parsed = parse(source, options);
    checkDiagnostics(`${fileName} [parse]`, parsed.diagnostics);

    for (const language of ["rules", "typescript"]) {
      const compiled = compile(source, { ...options, language });

      if (compiled.diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
        checkDiagnostics(`${fileName} [${language}]`, compiled.diagnostics);
      }

      if (compiled.output === undefined) {
        throw new Error(`${fileName} [${language}] produced no output during in-process preflight`);
      }
    }

    const parseMetrics = timeInProcess(`${fileName} parse`, () => {
      const result = parse(source, options);
      checkDiagnostics(`${fileName} [parse]`, result.diagnostics);
    });

    const rulesMetrics = timeInProcess(`${fileName} compile rules`, () => {
      const result = compile(source, { ...options, language: "rules" });
      checkDiagnostics(`${fileName} [rules]`, result.diagnostics);
    });

    const typescriptMetrics = timeInProcess(`${fileName} compile typescript`, () => {
      const result = compile(source, { ...options, language: "typescript" });
      checkDiagnostics(`${fileName} [typescript]`, result.diagnostics);
    });

    results.push({
      fixture: fixture.name,
      bytes: fixture.bytes,
      operations: {
        parse: parseMetrics,
        rules: rulesMetrics,
        typescript: typescriptMetrics,
      },
    });
  }

  return results;
}

function printReport({
  upstream,
  fixtures,
  workloads,
  inProcess,
  summary,
  warnings,
  options,
  timeoutSeconds,
}) {
  console.log("Fireward rewrite benchmark");
  console.log(`Node ${process.version}, ${process.platform}-${process.arch}`);
  console.log(
    `Upstream: fireward ${upstream.version} (${upstream.source})${upstream.usesRosetta ? " via Rosetta 2" : ""}`,
  );
  console.log(`Rewrite: ${REWRITE_CLI}`);
  console.log(
    `Corpus: ${fixtures.length} fixtures × ${TARGETS.length} targets; ` +
      `adaptive budget ${ADAPTIVE_BUDGET_MS} ms, timeout ${timeoutSeconds}s, seed ${SEED}`,
  );
  console.log(
    "Ratio = upstream median / TS median (> 1 means the TS rewrite is faster; 2.00x = twice as fast).",
  );
  console.log("");

  const workloadRows = workloads.map((workload) => [
    workload.fixture,
    workload.target,
    formatBytes(workload.bytes),
    String(workload.iterations),
    formatMetricGroup(workload.upstream),
    formatMetricGroup(workload.rewrite),
    formatRatio(workload.ratio),
    workload.verdict,
  ]);
  const workloadHeaders = [
    "Fixture",
    "Target",
    "Size",
    "N",
    "Upstream ms (med / p95 / min / mean ± sd)",
    "TS ms (med / p95 / min / mean ± sd)",
    "Ratio",
    "Verdict",
  ];

  console.log("CLI-to-CLI wall time");
  console.log(renderTable(workloadHeaders, workloadRows));
  console.log("");

  console.log(
    `Summary: ${workloads.length} workloads — ${summary.faster} faster, ` +
      `${summary.slower} slower, ${summary.same} same.`,
  );

  if (warnings.length === 0) {
    console.log(`Output check: all ${workloads.length} workloads produced byte-identical output.`);
  } else {
    console.log(
      `Output check: ${summary.outputMatches}/${workloads.length} workloads byte-identical; ` +
        `${warnings.length} mismatch${warnings.length === 1 ? "" : "es"}:`,
    );

    for (const warning of warnings) {
      console.log(`  - ${warning}`);
    }
  }

  console.log("");
  console.log(`TS in-process breakdown (N=${IN_PROCESS_ITERATIONS}, ${IN_PROCESS_WARMUP} warm-up)`);
  const inProcessHeaders = [
    "Fixture",
    "Size",
    "parse ms (med / p95 / min / mean ± sd)",
    "rules compile ms (med / p95 / min / mean ± sd)",
    "typescript compile ms (med / p95 / min / mean ± sd)",
  ];
  const inProcessRows = inProcess.map((entry) => [
    entry.fixture,
    formatBytes(entry.bytes),
    formatMetricGroup(entry.operations.parse),
    formatMetricGroup(entry.operations.rules),
    formatMetricGroup(entry.operations.typescript),
  ]);

  console.log(renderTable(inProcessHeaders, inProcessRows));

  if (options.json) {
    console.log("");
    console.log(`JSON report written to ${options.json}`);
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    console.log(HELP);
    return;
  }

  if (!existsSync(REWRITE_CLI)) {
    throw new Error(`Rewrite CLI build not found: ${REWRITE_CLI}. Run pnpm build first.`);
  }

  if (!existsSync(REWRITE_ENTRY)) {
    throw new Error(`Rewrite library build not found: ${REWRITE_ENTRY}. Run pnpm build first.`);
  }

  const timeoutSeconds = options.timeout ?? DEFAULT_TIMEOUT_SECONDS;
  const timeoutMs = timeoutSeconds * 1000;
  const upstream = await resolveUpstreamBinary({ override: options.upstream });
  const tempDirectory = mkdtempSync(join(tmpdir(), "fireward-bench-"));
  const warnings = [];

  try {
    const customFixtures = options.files.map((filePath) => {
      const resolvedPath = resolve(filePath);

      if (!existsSync(resolvedPath)) {
        throw new Error(`Ward file not found: ${String(filePath)}`);
      }

      return {
        name: basename(resolvedPath),
        path: resolvedPath,
      };
    });
    const baseFixtures =
      customFixtures.length > 0
        ? customFixtures
        : [...SHARED_FIXTURES, ...writeSyntheticFixtures(join(tempDirectory, "generated"))];
    const allFixtures = baseFixtures.map((fixture) => ({
      ...fixture,
      bytes: readFileSync(fixture.path).length,
    }));
    const fixtures = options.filter
      ? allFixtures.filter((fixture) => fixture.name.includes(options.filter))
      : allFixtures;

    if (fixtures.length === 0) {
      throw new Error(`No fixtures match --filter "${options.filter}".`);
    }

    const rng = createRng(SEED);
    const workloads = [];

    for (const fixture of fixtures) {
      for (const target of TARGETS) {
        const preflight = runPreflight({ fixture, target, upstream, timeoutMs });
        const { iterations, warmup } = chooseRunCounts(preflight.estimateMs, options);

        console.error(
          `[${workloads.length + 1}/${fixtures.length * TARGETS.length}] ` +
            `${fixture.name} [${target.name}] — ${warmup} warm-up, ${iterations} timed runs`,
        );

        const args = commandArgs(fixture.path, target);
        const upstreamCommand = {
          label: `fireward (upstream) ${fixture.name} [${target.name}]`,
          command: upstream.path,
          args,
          timeoutMs,
        };
        const rewriteCommand = {
          label: `fireward.ts (rewrite) ${fixture.name} [${target.name}]`,
          command: process.execPath,
          args: [REWRITE_CLI, ...args],
          timeoutMs,
        };
        const measured = measureWorkload({
          upstream: upstreamCommand,
          rewrite: rewriteCommand,
          warmup,
          iterations,
          rng,
        });
        const ratio = measured.upstream.medianMs / measured.rewrite.medianMs;
        const verdict = ratio > 1 ? "TS faster" : ratio < 1 ? "TS slower" : "same";

        if (!preflight.outputMatches) {
          warnings.push(
            `${fixture.name} [${target.name}]: CLI outputs differ ` +
              `(upstream ${preflight.upstreamOutputBytes} bytes, ` +
              `rewrite ${preflight.rewriteOutputBytes} bytes)`,
          );
        }

        workloads.push({
          fixture: fixture.name,
          target: target.name,
          bytes: fixture.bytes,
          generated: fixture.generated ?? false,
          iterations,
          warmup,
          outputMatches: preflight.outputMatches,
          upstreamOutputBytes: preflight.upstreamOutputBytes,
          rewriteOutputBytes: preflight.rewriteOutputBytes,
          upstream: measured.upstream,
          rewrite: measured.rewrite,
          ratio,
          verdict,
        });
      }
    }

    console.error("Measuring TS in-process parse/compile breakdown...");
    const inProcess = await measureInProcess(fixtures);
    const summary = {
      workloads: workloads.length,
      faster: workloads.filter((workload) => workload.verdict === "TS faster").length,
      slower: workloads.filter((workload) => workload.verdict === "TS slower").length,
      same: workloads.filter((workload) => workload.verdict === "same").length,
      outputMatches: workloads.filter((workload) => workload.outputMatches).length,
    };
    const report = {
      meta: {
        generatedAt: new Date().toISOString(),
        node: process.version,
        platform: `${process.platform}-${process.arch}`,
        upstream: {
          version: upstream.version,
          source: upstream.source,
          digest: upstream.digest,
          usesRosetta: upstream.usesRosetta ?? false,
        },
        rewrite: {
          cliPath: REWRITE_CLI,
          entryPath: REWRITE_ENTRY,
        },
        seed: SEED,
        adaptiveBudgetMs: ADAPTIVE_BUDGET_MS,
        ratioDefinition: "upstream.medianMs / rewrite.medianMs",
        timeoutSeconds,
        inProcess: {
          warmup: IN_PROCESS_WARMUP,
          iterations: IN_PROCESS_ITERATIONS,
        },
      },
      workloads,
      inProcess,
      summary,
    };

    if (options.json) {
      const jsonPath = options.json;
      mkdirSync(dirname(jsonPath), { recursive: true });
      writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    }

    printReport({
      upstream,
      fixtures,
      workloads,
      inProcess,
      summary,
      warnings,
      options,
      timeoutSeconds,
    });
  } finally {
    rmSync(tempDirectory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  if (error instanceof UsageError) {
    console.error(`error: ${error.message}\n\n${HELP}`);
    process.exitCode = 2;
    return;
  }

  console.error(`error: ${error.message}`);
  process.exitCode = 1;
});
