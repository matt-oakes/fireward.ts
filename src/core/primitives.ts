/**
 * The primitive type names (spec §4.4).
 *
 * Shared by the validator (which accepts them without a declaration) and the
 * rules generator (which maps them to Firestore checks). `number` is
 * deliberately absent: it is a banned type name, not a primitive.
 */
export const PRIMITIVES: ReadonlySet<string> = new Set([
  "list",
  "string",
  "bool",
  "timestamp",
  "null",
  "int",
  "float",
  "map",
  "any",
  "latlng",
]);
