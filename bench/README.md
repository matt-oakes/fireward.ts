# Benchmarking tool

Compares the performance of the TypeScript rewrite against the original Haskell
`fireward` 2.0.19 CLI. This is a standalone reporting tool — it has no pass/fail
gate and does not run in CI.

## Requirements

- Node.js 22 or newer and a built rewrite (`pnpm build` creates `dist/cli.js` and
  `dist/index.mjs`).
- Network access on first use, to download the pinned upstream release binary.
  The download is cached in `bench/.cache/` and verified against a pinned SHA-256
  checksum.
- Apple Silicon macOS needs Rosetta 2 for the x86_64 upstream macOS binary
  (`softwareupdate --install-rosetta`). Linux x86_64 uses the native upstream
  binary.

## Usage

```sh
pnpm build
node bench/run.mjs
```

Useful options:

```sh
node bench/run.mjs --iterations 3 --warmup 1 --json bench-report.json
node bench/run.mjs --upstream /path/to/fireward-2.0.19
node bench/run.mjs --filter smoke-test
node bench/run.mjs --file path/to/my-rules.ward
node bench/run.mjs --file first.ward --file second.ward
```

| Option              | Meaning                                                                                            |
| ------------------- | -------------------------------------------------------------------------------------------------- |
| `--upstream PATH`   | Use this `fireward` 2.0.19 binary instead of the cached download (`FIREWARD_UPSTREAM` also works). |
| `--iterations N`    | Fixed number of timed runs for every workload (default: adaptive 3–10).                            |
| `--warmup N`        | Fixed number of warm-up runs for every workload (default: adaptive 1–2).                           |
| `--file PATH`       | Benchmark PATH (a `.ward` file) instead of the default corpus; repeatable for multiple files.      |
| `--filter TEXT`     | Only benchmark fixtures whose name contains `TEXT`.                                                |
| `--timeout SECONDS` | Abort any CLI invocation that exceeds this limit (default: 120).                                   |
| `--json PATH`       | Write the full report, including raw samples, as JSON.                                             |
| `-h`, `--help`      | Show usage.                                                                                        |

## What it measures

**CLI-to-CLI wall time** is the headline comparison: each workload spawns both
CLIs on the same `.ward` file and output target, with stdout/stderr discarded so
the measurement reflects the normal redirected-to-file workflow. Warm-up runs
are followed by timed TS/upstream runs in a seeded, randomized order to reduce
drift. Every workload reports median, p95, min, mean and standard deviation, plus
the `upstream median / TS median` ratio (above 1 means the rewrite is faster, e.g. `2.00x` means twice as fast).

Without `--iterations`, the number of timed runs is adapted from a preflight
measurement so a workload gets roughly 10 seconds of timed runs, clamped to
3–10 iterations and 1–2 warm-up runs. The preflight also requires both CLIs to
exit 0 with non-empty output; byte-equality of their output is reported as a
warning-only check so semantic differences are visible without blocking timing.

**TS in-process breakdown** runs `parse`, `compile(..., "rules")` and
`compile(..., "typescript")` from `dist/index.mjs` in the benchmark process
(5 timed runs after 1 warm-up) to show the compiler-core cost without Node
startup. It is diagnostic only.

## Corpus

The committed shared-valid corpus is the 74 KB
`test/backwards-compatibility/fixtures/upstream/smoke-test.ward` plus the seven
upstream example files both compilers accept (`array`, `const`, `indent`,
`integ`, `map`, `simple`, `small`). `complete.ward` is excluded because the
rewrite intentionally rejects its shared read/write directive on a typed path
(`FW203`, deviation D14).

Additionally, the tool deterministically generates synthetic `.ward` files at
roughly 250 KB, 1 MB and 4 MB in a temporary directory at runtime. To keep both
compilers practical, each generated file uses a small fixed number of match
rules whose allow conditions contain long string literals rather than thousands
of small declarations or very deep boolean expressions: upstream's compile time
grows superlinearly with declaration/statement counts, and long `&&` chains
overflow the rewrite's recursive expression visitor. Both compilers accept these
files and compile time dominates process startup.

Each CLI invocation has a timeout (120 seconds by default, configurable with
`--timeout`) so a pathologically slow run aborts instead of hanging.

Both `rules` and `typescript` targets are benchmarked for every fixture.
