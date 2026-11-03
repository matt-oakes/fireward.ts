import { defineConfig } from "oxlint";

export default defineConfig({
  plugins: ["typescript", "unicorn", "oxc"],
  categories: {
    correctness: "error",
  },
  rules: {},
  ignorePatterns: [
    // Vendored upstream fixtures are copied byte-for-byte; never lint them.
    "test/e2e/wards/**",
    "test/parity/fixtures/**",
  ],
  options: {
    typeAware: true,
  },
  env: {
    builtin: true,
  },
});
