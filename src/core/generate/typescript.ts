import type { File } from "../ast.js";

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

/**
 * Generate TypeScript declarations.
 *
 * Slice 1 emits the preamble and no declarations. Type aliases land in slice 6.
 */
export function generateTypeScript(_ast: File): string {
  return PREAMBLE_WITH_SEPARATOR;
}
