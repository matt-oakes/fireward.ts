import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Keeps src/version.ts in sync with package.json.
 *
 * Run automatically by the `version` lifecycle script during `npm version`.
 */

const packageJsonPath = fileURLToPath(new URL("../package.json", import.meta.url));
const versionFilePath = fileURLToPath(new URL("../src/version.ts", import.meta.url));

const { version } = JSON.parse(readFileSync(packageJsonPath, "utf8"));

if (typeof version !== "string" || version.length === 0) {
  throw new Error("package.json does not contain a valid version");
}

const source = readFileSync(versionFilePath, "utf8");
const pattern = /^export const VERSION = "[^"]*";$/m;

if (!pattern.test(source)) {
  throw new Error("Could not find VERSION declaration in src/version.ts");
}

const updated = source.replace(pattern, `export const VERSION = "${version}";`);

if (updated !== source) {
  writeFileSync(versionFilePath, updated);
}
