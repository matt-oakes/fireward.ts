import type {
  ErrorNode,
  Field,
  File,
  InlineType,
  NodeOrError,
  TopLevel,
  TupleElement,
  TypeRef,
} from "../ast.js";
import { InternalCompilerError } from "../diagnostics.js";

/**
 * The hardcoded TypeScript preamble, preserved byte-for-byte from upstream
 * Fireward 2.0.19 (`TSGenerator.stdTypes`).
 */
export const TS_PREAMBLE = [
  "export type WardFieldValue = { isEqual: (other: WardFieldValue) => boolean };",
  "export type WardTimestamp = {seconds: number, nanoseconds: number, toDate: ()=>Date, isEqual: (other: WardTimestamp)=>boolean, toMillis: ()=>number, valueOf: ()=>string};",
  "export function isTimestamp(v: any): v is WardTimestamp { return !!v && (typeof v=='object') && !!v.toDate && !!v.toMillis && (typeof v.nanoseconds=='number') && (typeof v.seconds=='number')};",
  "export type WardGeoPoint = { latitude: number, longitude: number, isEqual: (other: WardGeoPoint)=>boolean, toJSON: ()=>{latitude: number, longitude: number} }",
  "export function isGeoPoint(v: any): v is WardGeoPoint {  return !!v && (typeof v=='object') && (typeof v.isEqual=='function')  && (typeof v.latitude=='number') && (typeof v.longitude=='number') };",
  "export type FirewardOutput = /** what you get from DB */ { timestamp: WardTimestamp|null; number: number; };",
  "export type FirewardInput = /** what you send to DB */ { timestamp: WardTimestamp|Date|WardFieldValue; number: number|WardFieldValue; };",
  "export type FirewardTypes = FirewardInput | FirewardOutput;",
].join("\n");

const PREAMBLE_WITH_SEPARATOR = `${TS_PREAMBLE}\n\n`;

const NATIVES: ReadonlyMap<string, string> = new Map([
  ["int", "Types['number']"],
  ["float", "Types['number']"],
  ["timestamp", "Types['timestamp']"],
  ["latlng", "WardGeoPoint"],
  ["bool", "boolean"],
  ["null", "null"],
  ["map", "Record<string, unknown>"],
  ["string", "string"],
  ["any", "any"],
]);

/**
 * Generate TypeScript declarations.
 *
 * This mirrors upstream `TSGenerator` at
 * `ac14c5fa21596a10a15ede30a7b7fb737a4aee8d`, including its output quirks:
 * the byte-for-byte preamble, no commas or semicolons between fields, blank
 * lines for non-type top-level declarations, and inline types inside tuples or
 * groups resetting to indentation 0.
 */
export function generateTypeScript(ast: File): string {
  return PREAMBLE_WITH_SEPARATOR + ast.declarations.map(generateTopLevel).join("\n");
}

function generateTopLevel(declaration: TopLevel): string {
  if (declaration.kind !== "typeAlias") {
    // Upstream's `gen` prints an empty string for every non-type declaration;
    // `joinLines` turns those into the blank lines the goldens pin.
    return "";
  }

  return topLevelType(declaration.name.name, declaration.definition);
}

function topLevelType(name: string, refs: TypeRef[]): string {
  return `export type ${name}<Types extends FirewardTypes = FirewardTypes> = ${typeRefList(0, refs)}`;
}

function typeRefList(indent: number, refs: TypeRef[]): string {
  return refs
    .map((ref) => typeRef(indent, ref))
    .join(" | ")
    .trim();
}

function typeRef(indent: number, ref: TypeRef): string {
  switch (ref.kind) {
    case "literalType":
      return ref.value;
    case "listType":
      return `${typeRef(indent, ref.element)}[]`;
    case "groupType":
      // Upstream resets the indentation for grouped types.
      return `(${typeRefList(0, ref.types)})`;
    case "tupleType":
      return `[${ref.elements.map((element) => tupleElement(expectNode(element))).join(", ")}]`;
    case "typeName":
      return NATIVES.get(ref.name.name) ?? `${ref.name.name}<Types>`;
    case "inlineType":
      return typeBlock(indent, ref);
    case "legacyListType":
      // `T[n]` desugars to n optional elements, not a fixed-length tuple.
      return `[${Array.from({ length: ref.size }, () => `${typeRefList(0, [ref.element])}?`).join(", ")}]`;
    case "error":
      throw new InternalCompilerError("cannot generate a TypeScript type from an error node");
  }
}

function tupleElement(element: TupleElement): string {
  const rendered = typeRefList(0, element.types);

  if (element.required) {
    return rendered;
  }

  if (element.types.length === 1) {
    return `${rendered}?`;
  }

  return `(${rendered})?`;
}

function typeBlock(indent: number, definition: InlineType): string {
  // Validations and `readonly`/`const` are intentionally ignored: upstream's
  // TypeScript output carries only the field shape.
  const fields = definition.fields.map((field) => fieldLine(indent + 2, expectNode(field)));

  return block(indent, fields);
}

function fieldLine(indent: number, field: Field): string {
  const optional = field.required ? "" : "?";
  return `${field.name.raw}${optional}: ${typeRefList(indent, field.types)}`;
}

function block(indentLevel: number, items: string[]): string {
  return [
    "{",
    items.map((item) => `${" ".repeat(indentLevel + 2)}${item}`).join("\n"),
    `${" ".repeat(indentLevel)}}`,
  ].join("\n");
}

function expectNode<T extends { kind: string }>(node: NodeOrError<T>): T {
  if (isErrorNode(node)) {
    throw new InternalCompilerError("cannot generate TypeScript from an error node");
  }

  return node;
}

function isErrorNode(node: { kind: string }): node is ErrorNode {
  return node.kind === "error";
}
