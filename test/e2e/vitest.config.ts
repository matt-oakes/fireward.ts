import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

/**
 * The e2e suite runs under `firebase emulators:exec`, which sets
 * `FIRESTORE_EMULATOR_HOST`. It is deliberately separate from the root
 * `vitest.config.ts`: the unit/backwards-compatibility projects must never start the emulator.
 */
export default defineConfig({
  root: fileURLToPath(new URL("../..", import.meta.url)),
  test: {
    name: "e2e",
    include: ["test/e2e/test/**/*.spec.ts"],
    environment: "node",
    // Upstream runs the suite serially against one emulator. Keeping files
    // serial also makes `clearFirestore()` deterministic across projects.
    fileParallelism: false,
    isolate: false,
    maxWorkers: 1,
    testTimeout: 20_000,
    hookTimeout: 30_000,
    passWithNoTests: false,
  },
});
