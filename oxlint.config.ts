import { defineConfig } from "oxlint";

export default defineConfig({
  plugins: ["typescript", "unicorn", "oxc"],
  categories: {
    correctness: "error",
  },
  rules: {
    // Ternary AST nodes deliberately use the property name `then` (spec §5.3).
    "unicorn/no-thenable": "off",
  },
  ignorePatterns: [
    // Vendored upstream fixtures are copied byte-for-byte; never lint them.
    "test/e2e/wards/**",
    "test/backwards-compatibility/fixtures/**",
  ],
  options: {
    typeAware: true,
  },
  env: {
    builtin: true,
  },
});
