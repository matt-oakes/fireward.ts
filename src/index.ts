export { compile } from "./core/compile.js";
export type { CompileOptions, CompileResult, Language } from "./core/compile.js";
export { InternalCompilerError } from "./core/diagnostics.js";
export type { Diagnostic, DiagnosticCode, Severity } from "./core/diagnostics.js";
export { parse } from "./core/parser/index.js";
export type { ParseOptions, ParseResult } from "./core/parser/index.js";
export type { Span } from "./core/source.js";
export type * from "./core/ast.js";
