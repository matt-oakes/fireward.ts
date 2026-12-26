import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const UPSTREAM_VERSION = "2.0.19";

const RELEASE_BASE = `https://github.com/bijoutrouvaille/fireward/releases/download/${UPSTREAM_VERSION}`;

const TARGETS = {
  "darwin-x64": {
    asset: "fireward-osx",
    sha256: "02cf6764a68c493f13e692ffb855d1dbc075accfe3920596ac5a21f41106ebb7",
  },
  // The macOS release binary is x86_64 and runs under Rosetta 2 on Apple Silicon.
  "darwin-arm64": {
    asset: "fireward-osx",
    sha256: "02cf6764a68c493f13e692ffb855d1dbc075accfe3920596ac5a21f41106ebb7",
  },
  "linux-x64": {
    asset: "fireward-linux",
    sha256: "075836016412430c9e560ca173a697eb3a4449898288a2c8e19bdd269128d52a",
  },
  "win32-x64": {
    asset: "fireward.exe",
    sha256: "c20961022b5e428db4c75e348d88f5ecb0d4f2f8c5936a8e471f9f3a1800a598",
  },
};

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function downloadAsset(url, destination, expectedSha256) {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Could not download ${url}: HTTP ${response.status} ${response.statusText}`);
  }

  const bytes = Buffer.from(await response.arrayBuffer());
  const actualSha256 = sha256(bytes);

  if (actualSha256 !== expectedSha256) {
    throw new Error(
      `Checksum mismatch for ${url}: expected ${expectedSha256}, got ${actualSha256}`,
    );
  }

  writeFileSync(destination, bytes);

  if (process.platform !== "win32") {
    chmodSync(destination, 0o755);
  }

  return actualSha256;
}

export async function resolveUpstreamBinary({ override, env = process.env } = {}) {
  const explicitPath = override ?? env.FIREWARD_UPSTREAM;

  if (explicitPath) {
    const binaryPath = resolve(explicitPath);

    if (!existsSync(binaryPath)) {
      throw new Error(`Upstream fireward binary not found: ${binaryPath}`);
    }

    return { path: binaryPath, version: UPSTREAM_VERSION, source: "override" };
  }

  const targetKey = `${process.platform}-${process.arch}`;
  const target = TARGETS[targetKey];

  if (!target) {
    throw new Error(
      `No pinned upstream fireward ${UPSTREAM_VERSION} binary for ${targetKey}. ` +
        "Pass --upstream PATH or set FIREWARD_UPSTREAM to a fireward 2.0.19 binary.",
    );
  }

  const cacheDir = join(
    dirname(fileURLToPath(import.meta.url)),
    ".cache",
    "upstream",
    UPSTREAM_VERSION,
  );
  const binaryPath = join(cacheDir, target.asset);

  if (existsSync(binaryPath)) {
    const digest = sha256(readFileSync(binaryPath));

    if (digest === target.sha256) {
      return {
        path: binaryPath,
        version: UPSTREAM_VERSION,
        source: "cache",
        digest,
        usesRosetta: targetKey === "darwin-arm64",
      };
    }

    rmSync(binaryPath, { force: true });
  }

  mkdirSync(cacheDir, { recursive: true });
  const url = `${RELEASE_BASE}/${target.asset}`;
  const digest = await downloadAsset(url, binaryPath, target.sha256);

  return {
    path: binaryPath,
    version: UPSTREAM_VERSION,
    source: "download",
    digest,
    usesRosetta: targetKey === "darwin-arm64",
  };
}
