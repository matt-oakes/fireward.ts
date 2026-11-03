import type { File } from "./ast.js";
import { InternalCompilerError, type Diagnostic } from "./diagnostics.js";
import { generateRules } from "./generate/rules.js";
import { generateTypeScript } from "./generate/typescript.js";
import { parse } from "./parser/index.js";
import { validate } from "./validate.js";

export type Language = "rules" | "typescript";

export type CompileOptions = {
  language: Language;
  fileName?: string;
};

export type CompileResult = {
  ast: File;
  diagnostics: Diagnostic[];
  output?: string;
};

/**
 * Compile a `.ward` source file: parse, validate, then generate.
 *
 * The AST is returned even when there are errors. `output` is present only
 * when there are no error diagnostics; warnings still generate output.
 */
export function compile(source: string, options: CompileOptions): CompileResult {
  const parseOptions = options.fileName === undefined ? {} : { fileName: options.fileName };
  const { ast, diagnostics } = parse(source, parseOptions);
  const validateOptions =
    options.fileName === undefined ? { source } : { source, fileName: options.fileName };
  const allDiagnostics = [...diagnostics, ...validate(ast, validateOptions)].sort(
    (left, right) => left.span.start - right.span.start,
  );

  if (allDiagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    return { ast, diagnostics: allDiagnostics };
  }

  const output = generate(options.language, ast);
  return { ast, diagnostics: allDiagnostics, output };
}

function generate(language: Language, ast: File): string {
  try {
    return language === "rules" ? generateRules(ast) : generateTypeScript(ast);
  } catch (error) {
    if (error instanceof InternalCompilerError) {
      throw error;
    }
    throw new InternalCompilerError("internal compiler error", { cause: error });
  }
}
