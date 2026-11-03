import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { parse } from "../../src/core/parser/index.js";

const testDirectory = fileURLToPath(new URL(".", import.meta.url));
const fixtureDirectories = [
  join(testDirectory, "fixtures", "upstream"),
  join(testDirectory, "..", "e2e", "wards"),
];

function wardFiles(directory: string): string[] {
  return readdirSync(directory)
    .filter((file) => file.endsWith(".ward"))
    .sort();
}

describe("parser fixture coverage", () => {
  it("parses every vendored .ward fixture without diagnostics", () => {
    const failures: string[] = [];

    for (const directory of fixtureDirectories) {
      for (const file of wardFiles(directory)) {
        const source = readFileSync(join(directory, file), "utf8");
        const { ast, diagnostics } = parse(source, { fileName: file });

        if (diagnostics.length > 0) {
          failures.push(
            `${file}: ${diagnostics
              .map(
                (diagnostic) =>
                  `${diagnostic.code} ${diagnostic.message} @${diagnostic.span.start}`,
              )
              .join("; ")}`,
          );
        }

        expect(ast.kind).toBe("file");
      }
    }

    expect(failures).toEqual([]);
  });
});
