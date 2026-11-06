import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

const DOC_FILES = [
  "README.md",
  "docs/language.md",
  "docs/migration.md",
  "docs/deviations.md",
  "docs/spec.md",
  "test/backwards-compatibility/README.md",
  "test/e2e/README.md",
] as const;

function read(path: string): string {
  return readFileSync(join(ROOT, path), "utf8");
}

describe("documentation set", () => {
  it("has a deviation section for every summary row and vice versa", () => {
    const ledger = read("docs/deviations.md");
    const summaryIds = [...ledger.matchAll(/^\| (D\d{2}) \|/gm)].flatMap((match) =>
      match[1] === undefined ? [] : [match[1]],
    );
    const sectionIds = [...ledger.matchAll(/^### (D\d{2}) —/gm)].flatMap((match) =>
      match[1] === undefined ? [] : [match[1]],
    );

    expect(summaryIds).toHaveLength(27);
    expect(new Set(summaryIds).size).toBe(27);
    expect([...sectionIds].sort()).toEqual([...summaryIds].sort());
  });

  it("gives every deviation original behaviour, rewrite behaviour, rationale, and affected tests", () => {
    const ledger = read("docs/deviations.md");
    const sections = ledger.split(/^### /m).slice(1);

    expect(sections).toHaveLength(27);

    for (const section of sections) {
      const id = /^(D\d{2}) —/.exec(section)?.[1] ?? "unknown";

      expect(section, `${id} original behaviour`).toContain("**Original:**");
      expect(section, `${id} rewrite behaviour`).toContain("**Rewrite:**");
      expect(section, `${id} rationale`).toContain("**Why:**");
      expect(section, `${id} affected tests`).toContain("**Affected tests:**");
    }
  });

  it("resolves every internal Markdown link and anchor", () => {
    for (const file of DOC_FILES) {
      const markdown = stripFencedCode(read(file));
      const base = dirname(join(ROOT, file));

      for (const link of markdownLinks(markdown)) {
        if (/^(?:https?:|mailto:)/.test(link)) {
          continue;
        }

        const [pathPart = "", anchor] = link.split("#", 2);
        const target = pathPart === "" ? join(ROOT, file) : resolve(base, pathPart);

        expect(existsSync(target), `${file}: missing link target ${link}`).toBe(true);

        if (anchor !== undefined && anchor !== "" && target.endsWith(".md")) {
          const headings = headingSlugs(read(relativeToRoot(target)));
          expect(headings, `${file}: missing anchor #${anchor} in ${pathPart}`).toContain(anchor);
        }
      }
    }
  });

  it("README covers install, status, CLI, docs, and licence", () => {
    const readme = read("README.md");

    expect(readme.toLowerCase()).toContain("pre-release");
    expect(readme).toContain("npm install -g fireward.ts");
    expect(readme).toContain("npx fireward.ts");
    expect(readme).toContain("fireward [options]");
    expect(readme).toContain("docs/language.md");
    expect(readme).toContain("docs/migration.md");
    expect(readme).toContain("docs/deviations.md");
    expect(readme).toContain("docs/spec.md");
    expect(readme).toContain("LICENSE");
    expect(readme).toContain("Bijou Trouvaille");
  });

  it("language reference covers the required language areas", () => {
    const language = read("docs/language.md");

    for (const heading of [
      "## Types",
      "### Type validation expressions",
      "## Paths and rules",
      "## Functions",
      "## Expressions",
      "## Option variables",
      "## Comments",
      "## Numeric model",
      "## Diagnostics",
    ]) {
      expect(language, `missing ${heading}`).toContain(heading);
    }

    expect(language).toContain("MIT licensed");
    expect(language).toContain("Bijou Trouvaille");
    expect(language).toContain("deviations.md");
  });

  it("migration guide covers every documented behaviour change", () => {
    const migration = read("docs/migration.md");

    for (const required of [
      "npm install -g fireward.ts",
      "FW203",
      "FW204",
      "FW205",
      "FW208",
      "FW209",
      "FW301",
      "FW302",
      "Exit 1",
      "Exit 2",
      "exit 70",
      "TTY",
      "stdout",
      "Numeric model",
      "Docker",
      "No codemod",
      "semantic parity",
      "1.0.0",
    ]) {
      expect(migration, `missing ${required}`).toContain(required);
    }
  });

  it("LICENSE preserves both copyright notices and the MIT text", () => {
    const license = read("LICENSE");

    expect(license).toContain("MIT License");
    expect(license).toContain("Copyright © 2026 Matt Oakes");
    expect(license).toContain("Bijou Trouvaille");
    expect(license).toContain("Permission is hereby granted");
  });

  it("backwards compatibility README records provenance and every upstream suite", () => {
    const backwardsCompatibility = read("test/backwards-compatibility/README.md");

    expect(backwardsCompatibility).toContain("ac14c5fa21596a10a15ede30a7b7fb737a4aee8d");
    expect(backwardsCompatibility).toContain("MIT");
    expect(backwardsCompatibility).toContain("Bijou Trouvaille");

    for (const suite of [
      "ParserSpec",
      "ExprParserSpec",
      "RuleParserSpec",
      "RuleGeneratorSpec",
      "TSGeneratorSpec",
      "LocSpec",
      "LogicPrinterSpec",
      "RuleLangSpec",
      "OptionParserSpec",
      "integration/",
    ]) {
      expect(backwardsCompatibility, `missing ${suite}`).toContain(suite);
    }
  });

  it("e2e README records provenance and the D25 adaptation", () => {
    const e2e = read("test/e2e/README.md");

    expect(e2e).toContain("ac14c5fa21596a10a15ede30a7b7fb737a4aee8d");
    expect(e2e).toContain("Mocha");
    expect(e2e).toContain("vitest");
    expect(e2e).toContain("compile");
    expect(e2e).toContain("D25");
    expect(e2e).toContain("FW203");
    expect(e2e).toContain("arraysAndTuples");
  });
});

function stripFencedCode(markdown: string): string {
  return markdown.replace(/```[\s\S]*?```/g, "");
}

function markdownLinks(markdown: string): string[] {
  const links: string[] = [];

  for (const match of markdown.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    const link = match[1];

    if (link !== undefined) {
      links.push(link);
    }
  }

  return links;
}

function headingSlugs(markdown: string): string[] {
  return [...markdown.matchAll(/^#{1,6} (.+)$/gm)].flatMap((match) => {
    const heading = match[1];

    return heading === undefined ? [] : [githubSlug(heading)];
  });
}

function githubSlug(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/<[^>]*>/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\t/g, " ")
    .replace(/ /g, "-");
}

function relativeToRoot(path: string): string {
  return path.slice(ROOT.length).replace(/^[/\\]/, "");
}
