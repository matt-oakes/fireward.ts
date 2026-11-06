import { defineConfig } from "oxfmt";

export default defineConfig({
  ignorePatterns: [
    // Vendored agent skills and the research analysis keep their upstream or
    // hand-written formatting.
    ".agents/**",
    "docs/research/**",
    // Vendored upstream fixtures are copied byte-for-byte; never reformat them.
    "test/e2e/wards/**",
    "test/backwards-compatibility/fixtures/**",
  ],
});
