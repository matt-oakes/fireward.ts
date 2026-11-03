import { defineConfig } from "tsdown";

export default defineConfig([
  {
    entry: { index: "./src/index.ts" },
    format: ["esm", "cjs"],
    dts: true,
    sourcemap: true,
    fixedExtension: true,
    exports: false,
    clean: true,
  },
  {
    entry: { cli: "./src/cli/main.ts" },
    format: ["esm"],
    dts: false,
    sourcemap: true,
    fixedExtension: false,
    exports: false,
    clean: false,
  },
]);
