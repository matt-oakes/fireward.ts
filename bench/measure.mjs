import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";

const MAX_BUFFER = 256 * 1024 * 1024;

export function runProcess({ command, args, capture = false, timeoutMs }) {
  const start = performance.now();
  const result = spawnSync(command, args, {
    maxBuffer: MAX_BUFFER,
    stdio: capture ? ["ignore", "pipe", "pipe"] : ["ignore", "ignore", "ignore"],
    timeout: timeoutMs,
  });
  const durationMs = performance.now() - start;

  if (result.error) {
    if (result.error.code === "ETIMEDOUT") {
      throw new Error(
        `Command timed out after ${(timeoutMs / 1000).toFixed(1)}s: ${command} ${args.join(" ")}`,
      );
    }

    throw new Error(`Failed to start ${command}: ${result.error.message}`);
  }

  return {
    durationMs,
    status: result.status,
    signal: result.signal,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function percentile(sorted, fraction) {
  if (sorted.length === 1) {
    return sorted[0];
  }

  const rank = (sorted.length - 1) * fraction;
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  const weight = rank - lower;

  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

export function summarize(samples) {
  const sorted = [...samples].sort((left, right) => left - right);
  const mean = samples.reduce((total, sample) => total + sample, 0) / samples.length;
  const variance =
    samples.reduce((total, sample) => total + (sample - mean) ** 2, 0) / samples.length;

  return {
    samplesMs: samples,
    medianMs: percentile(sorted, 0.5),
    p95Ms: percentile(sorted, 0.95),
    minMs: sorted[0],
    maxMs: sorted[sorted.length - 1],
    meanMs: mean,
    stdDevMs: Math.sqrt(variance),
  };
}

export function createRng(seed = 0x9e3779b9) {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function checkTimedRun(label, result) {
  if (result.status !== 0) {
    const stderr = result.stderr?.toString("utf8").trim() ?? "";
    throw new Error(
      `${label} failed during timing with exit code ${result.status}` +
        (stderr ? `:\n${stderr}` : ""),
    );
  }
}

export function measureWorkload({ upstream, rewrite, warmup, iterations, rng }) {
  for (let index = 0; index < warmup; index += 1) {
    const commands = index % 2 === 0 ? [upstream, rewrite] : [rewrite, upstream];

    for (const command of commands) {
      checkTimedRun(command.label, runProcess(command));
    }
  }

  const upstreamSamples = [];
  const rewriteSamples = [];

  for (let index = 0; index < iterations; index += 1) {
    const rewriteFirst = rng() < 0.5;
    const order = rewriteFirst ? [rewrite, upstream] : [upstream, rewrite];

    for (const command of order) {
      const result = runProcess(command);
      checkTimedRun(command.label, result);

      if (command === upstream) {
        upstreamSamples.push(result.durationMs);
      } else {
        rewriteSamples.push(result.durationMs);
      }
    }
  }

  return {
    upstream: summarize(upstreamSamples),
    rewrite: summarize(rewriteSamples),
  };
}
