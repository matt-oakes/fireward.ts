import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { VERSION } from "../../src/version.js";

const pkg = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
) as Record<string, unknown>;

describe("package metadata", () => {
  it("matches the implementation spec", () => {
    expect(pkg.name).toBe("fireward.ts");
    expect(pkg.version).toBe("1.0.0-beta.1");
    expect(pkg.description).toBe(
      "A TypeScript rewrite of Fireward. A tool to generate Firestore rules and TypeScript types.",
    );
    expect(pkg.license).toBe("MIT");
    expect(pkg.author).toBe("Matt Oakes <hello@mattoakes.net>");
    expect(pkg.type).toBe("module");
    expect(pkg.engines).toEqual({ node: ">=22" });
    expect(pkg.packageManager).toBe("pnpm@12.15.0");
    expect(pkg.bin).toEqual({ fireward: "./dist/cli.js" });
    expect(pkg.files).toEqual(["dist", "README.md", "LICENSE"]);
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.publishConfig).toEqual({ access: "public", provenance: true });
    expect(pkg.main).toBe("./dist/index.cjs");
    expect(pkg.module).toBe("./dist/index.mjs");
    expect(pkg.types).toBe("./dist/index.d.cts");
    expect(pkg.repository).toEqual({
      type: "git",
      url: "git+https://github.com/matt-oakes/fireward.ts.git",
    });
    expect(pkg.homepage).toBe("https://github.com/matt-oakes/fireward.ts#readme");
    expect(pkg.bugs).toEqual({ url: "https://github.com/matt-oakes/fireward.ts/issues" });
    expect(Array.isArray(pkg.keywords)).toBe(true);
  });

  it("keeps the CLI version in sync with package.json", () => {
    expect(VERSION).toBe(pkg.version);
  });

  it("exports the library with types for ESM and CJS", () => {
    const exportsMap = pkg.exports as Record<string, unknown>;

    expect(exportsMap["."]).toEqual({
      import: { types: "./dist/index.d.mts", default: "./dist/index.mjs" },
      require: { types: "./dist/index.d.cts", default: "./dist/index.cjs" },
    });
    expect(exportsMap["./package.json"]).toBe("./package.json");
  });

  it("has the test and build scripts required by the spec", () => {
    const scripts = pkg.scripts as Record<string, string>;

    expect(scripts["test:unit"]).toBe("vitest run --project unit");
    expect(scripts["test:backwards-compatibility"]).toBe(
      "vitest run --project backwards-compatibility",
    );
    expect(scripts.build).toBe("tsdown");
  });
});
