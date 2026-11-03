import type { File } from "../ast.js";

/**
 * Generate Firestore rules.
 *
 * Slice 1 emits the wrapper and an empty body. Declarations, type functions,
 * path augmentation, and option variables land in later slices.
 */
export function generateRules(_ast: File): string {
  const body: string = "";
  const bodyBlock =
    body === ""
      ? "    "
      : body
          .split("\n")
          .map((line) => `    ${line}`)
          .join("\n");

  return [
    "rules_version = '2';",
    "service cloud.firestore {",
    "  match /databases/{database}/documents {",
    bodyBlock,
    "  }",
    "}",
  ].join("\n");
}
