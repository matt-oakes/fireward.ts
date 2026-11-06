import { expect } from "vitest";

import type { File } from "../../src/core/ast.js";
import { parse } from "../../src/core/parser/index.js";

/**
 * Parse a file that is expected to be valid, returning its AST.
 *
 * Backwards compatibility tests compare the AST without spans: spans are covered by the
 * dedicated span tests, and keeping them out of the expected trees makes the
 * translated upstream assertions readable.
 */
export function parseFile(source: string): File {
  const result = parse(source);

  expect(result.diagnostics).toEqual([]);
  return result.ast;
}

export function stripSpans(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripSpans);
  }

  if (value !== null && typeof value === "object") {
    const result: Record<string, unknown> = {};

    for (const [key, child] of Object.entries(value)) {
      if (key === "span") {
        continue;
      }
      result[key] = stripSpans(child);
    }

    return result;
  }

  return value;
}

export function ident(name: string, raw = name): Record<string, unknown> {
  return { kind: "ident", name, raw };
}

export function typeName(name: string): Record<string, unknown> {
  return { kind: "typeName", name: ident(name) };
}

export function literalType(
  value: string,
  literalKind: "string" | "number" | "boolean",
): Record<string, unknown> {
  return { kind: "literalType", value, literalKind };
}

export function inlineType(
  fields: unknown[],
  validations: unknown[] = [],
): Record<string, unknown> {
  return { kind: "inlineType", fields, validations };
}

export function field(
  name: string,
  types: unknown[],
  options: { required?: boolean; readonly?: boolean; const?: boolean; raw?: string } = {},
): Record<string, unknown> {
  return {
    kind: "field",
    name: ident(name, options.raw ?? name),
    required: options.required ?? true,
    readonly: options.readonly ?? false,
    const: options.const ?? false,
    types,
  };
}

export function tupleType(elements: unknown[]): Record<string, unknown> {
  return { kind: "tupleType", elements };
}

export function tupleElement(types: unknown[], required = true): Record<string, unknown> {
  return { kind: "tupleElement", required, types };
}

export function listType(element: unknown): Record<string, unknown> {
  return { kind: "listType", element };
}

export function legacyListType(element: unknown, size: number): Record<string, unknown> {
  return { kind: "legacyListType", element, size };
}

export function groupType(types: unknown[]): Record<string, unknown> {
  return { kind: "groupType", types };
}

export function validation(methods: string[], body: unknown): Record<string, unknown> {
  return { kind: "validation", methods, body };
}

export function typeAlias(name: string, definition: unknown[]): Record<string, unknown> {
  return { kind: "typeAlias", name: ident(name), definition };
}

export function option(
  name: string,
  raw: string,
  kind: "string" | "number",
): Record<string, unknown> {
  return { kind: "option", name: ident(name), value: { raw, kind } };
}

export function pathStatic(name: string): Record<string, unknown> {
  return { kind: "pathStatic", name };
}

export function pathVariable(name: string): Record<string, unknown> {
  return { kind: "pathVariable", name: ident(name) };
}

export function pathWildcard(name: string): Record<string, unknown> {
  return { kind: "pathWildcard", name: ident(name) };
}

export function matchDef(
  parts: unknown[],
  type: unknown[] | null,
  body: unknown[],
): Record<string, unknown> {
  return { kind: "match", parts, type, body };
}

export function allow(ops: string[], condition: unknown = null): Record<string, unknown> {
  return { kind: "allow", ops, condition };
}

export function functionDef(
  name: string,
  params: string[],
  lets: unknown[],
  body: unknown,
): Record<string, unknown> {
  return {
    kind: "function",
    name: ident(name),
    params: params.map((param) => ident(param)),
    lets,
    body,
  };
}

export function letBinding(name: string, value: unknown): Record<string, unknown> {
  return { kind: "let", name: ident(name), value };
}

export function num(value: number, numberKind: "int" | "float" = "int"): Record<string, unknown> {
  return { kind: "number", value, numberKind };
}

export function str(raw: string): Record<string, unknown> {
  return { kind: "string", raw };
}

export function bool(value: boolean): Record<string, unknown> {
  return { kind: "boolean", value };
}

export function variable(name: string): Record<string, unknown> {
  return { kind: "var", name };
}

export function binary(op: string, left: unknown, right: unknown): Record<string, unknown> {
  return { kind: "binary", op, left, right };
}

export function call(name: string, args: unknown[] = []): Record<string, unknown> {
  return { kind: "call", name, args };
}

export function file(declarations: unknown[]): Record<string, unknown> {
  return { kind: "file", declarations };
}
