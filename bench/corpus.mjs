import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const UPSTREAM_FIXTURE_DIR = join(REPO_ROOT, "test/backwards-compatibility/fixtures/upstream");

// complete.ward is excluded: the rewrite intentionally rejects its shared
// read/write directive on a typed path (FW203, deviation D14).
const UPSTREAM_EXAMPLES = [
  "array.ward",
  "const.ward",
  "indent.ward",
  "integ.ward",
  "map.ward",
  "simple.ward",
  "small.ward",
];

export const SHARED_FIXTURES = [
  { name: "smoke-test.ward", path: join(UPSTREAM_FIXTURE_DIR, "smoke-test.ward") },
  ...UPSTREAM_EXAMPLES.map((name) => ({ name, path: join(UPSTREAM_FIXTURE_DIR, name) })),
];

const SYNTHETIC_TARGETS = [
  { name: "generated-250kb.ward", bytes: 250 * 1024 },
  { name: "generated-1mb.ward", bytes: 1024 * 1024 },
  { name: "generated-4mb.ward", bytes: 4 * 1024 * 1024 },
];

const SYNTHETIC_MATCH_COUNT = 8;
const SYNTHETIC_EMPTY_PADDING_OVERHEAD = 220;

const SYNTHETIC_HEADER = [
  "function isOwner(uid) {",
  "  return request.auth != null && request.auth.uid == uid;",
  "}",
  "type T0 = { id: string, ownerId: string, count: int, active: bool }",
  "",
].join("\n");

function buildSyntheticSource(padLength) {
  const padding = "x".repeat(padLength);
  const condition = `isOwner(docId) && request.resource.data.id != "${padding}"`;
  const parts = [SYNTHETIC_HEADER];

  for (let index = 0; index < SYNTHETIC_MATCH_COUNT; index += 1) {
    parts.push(
      [
        `match /col${index}/{docId} is T0 {`,
        "  allow read: true;",
        `  allow create, update: if ${condition};`,
        "  allow delete: if isOwner(docId);",
        "}",
        "",
      ].join("\n"),
    );
  }

  return parts.join("");
}

export function createSyntheticSource(targetBytes) {
  // Keep the number of statements and expression depth small, with the bulk of
  // the bytes inside string literals in the allow conditions. Upstream fireward
  // grows superlinearly with declaration/statement counts, while very deep
  // `&&` chains overflow the rewrite's recursive expression visitor; this shape
  // keeps both compilers practical at 250 KB through 4 MB.
  let padLength = Math.max(
    1,
    Math.floor(targetBytes / SYNTHETIC_MATCH_COUNT) - SYNTHETIC_EMPTY_PADDING_OVERHEAD,
  );
  let source = buildSyntheticSource(padLength);

  while (Buffer.byteLength(source) < targetBytes) {
    const deficit = targetBytes - Buffer.byteLength(source);
    padLength += Math.max(1, Math.ceil(deficit / SYNTHETIC_MATCH_COUNT));
    source = buildSyntheticSource(padLength);
  }

  return source;
}

export function writeSyntheticFixtures(directory) {
  mkdirSync(directory, { recursive: true });

  return SYNTHETIC_TARGETS.map(({ name, bytes: targetBytes }) => {
    const source = createSyntheticSource(targetBytes);
    const path = join(directory, name);

    writeFileSync(path, source, "utf8");

    return {
      name,
      path,
      bytes: Buffer.byteLength(source),
      generated: true,
    };
  });
}
