import type {
  AllowDirective,
  AllowOp,
  Expr,
  Field,
  File,
  FunctionDef,
  MatchDef,
  TopLevel,
  TypeAlias,
  TypeRef,
} from "./ast.js";
import {
  DIAGNOSTIC_CODES,
  DIAGNOSTIC_HELP,
  DIAGNOSTIC_LABELS,
  DIAGNOSTIC_MESSAGES,
  type Diagnostic,
} from "./diagnostics.js";
import { SourceFile, type Span } from "./source.js";

export type ValidateOptions = {
  /** The source text, used for precise spans and declaration locations. */
  source?: string;
  /** Display name used in diagnostics and the FW205 help line. */
  fileName?: string;
};

const READ_OPS: ReadonlySet<AllowOp> = new Set(["read", "get", "list"]);
const WRITE_OPS: ReadonlySet<AllowOp> = new Set(["write", "create", "update"]);

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

const PRIMITIVES: ReadonlySet<string> = new Set([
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

/**
 * Validate a parsed file.
 *
 * The validator is a pure AST walker: it returns diagnostics and never mutates
 * the tree. It runs after parsing and before generation (spec §4.9).
 */
export function validate(ast: File, options: ValidateOptions = {}): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const source = options.source;
  const fileName = options.fileName;

  const report = (diagnostic: Omit<Diagnostic, "fileName">): void => {
    diagnostics.push(fileName === undefined ? diagnostic : { ...diagnostic, fileName });
  };

  const aliases = new Map<string, TypeAlias>();

  for (const declaration of ast.declarations) {
    if (declaration.kind !== "typeAlias") {
      continue;
    }

    const first = aliases.get(declaration.name.name);

    if (first === undefined) {
      aliases.set(declaration.name.name, declaration);
      continue;
    }

    report({
      code: DIAGNOSTIC_CODES.duplicateType,
      severity: "error",
      message: DIAGNOSTIC_MESSAGES.duplicateType(declaration.name.name),
      span: declaration.name.span,
      label: DIAGNOSTIC_LABELS.duplicateType,
      help: [firstDeclarationHelp(first, source, fileName)],
    });
  }

  const context: Context = { report, source, aliases };

  for (const declaration of ast.declarations) {
    visitTopLevel(declaration, context);
  }

  return diagnostics.sort((left, right) => left.span.start - right.span.start);
}

type Context = {
  report: (diagnostic: Omit<Diagnostic, "fileName">) => void;
  source: string | undefined;
  aliases: ReadonlyMap<string, TypeAlias>;
};

function firstDeclarationHelp(
  declaration: TypeAlias,
  source: string | undefined,
  fileName: string | undefined,
): string {
  const name = fileName ?? "<stdin>";

  if (source === undefined) {
    return `first declared at ${name}`;
  }

  // Point at the declared name: it is the token that collides with the duplicate.
  const { line, column } = new SourceFile(source).lineColumnAt(declaration.name.span.start);
  return DIAGNOSTIC_HELP.duplicateType(name, line, column);
}

function visitTopLevel(declaration: TopLevel, context: Context): void {
  switch (declaration.kind) {
    case "option":
      return;
    case "typeAlias":
      visitTypeRefs(declaration.definition, context);
      return;
    case "function":
      visitFunction(declaration, context);
      return;
    case "match":
      visitMatch(declaration, context);
      return;
    case "error":
      return;
  }
}

function visitFunction(fn: FunctionDef, context: Context): void {
  for (const binding of fn.lets) {
    if (binding.kind === "error") {
      continue;
    }

    const raw = binding.name.raw.trim();

    if (!IDENTIFIER.test(raw)) {
      context.report({
        code: DIAGNOSTIC_CODES.invalidLetName,
        severity: "error",
        message: DIAGNOSTIC_MESSAGES.invalidLetName,
        span: binding.name.span,
        label: `found \`${raw}\``,
        help: [DIAGNOSTIC_HELP.invalidLetName()],
      });
    }

    visitExpr(binding.value, context);
  }

  visitExpr(fn.body, context);
}

function visitMatch(match: MatchDef, context: Context): void {
  if (match.type !== null) {
    visitTypeRefs(match.type, context);

    for (const item of match.body) {
      if (item.kind === "allow") {
        checkAllowDirective(item, context);
      }
    }
  }

  for (const item of match.body) {
    switch (item.kind) {
      case "allow":
        if (item.condition !== null) {
          visitExpr(item.condition, context);
        }
        break;
      case "match":
        visitMatch(item, context);
        break;
      case "function":
        visitFunction(item, context);
        break;
      case "error":
        break;
    }
  }
}

function checkAllowDirective(directive: AllowDirective, context: Context): void {
  const readOp = directive.ops.find((op) => READ_OPS.has(op));
  const writeOp = directive.ops.find((op) => WRITE_OPS.has(op));

  if (readOp === undefined || writeOp === undefined) {
    return;
  }

  const readIndex = directive.ops.indexOf(readOp);
  const writeIndex = directive.ops.indexOf(writeOp);
  const first = readIndex < writeIndex ? readOp : writeOp;
  const second = readIndex < writeIndex ? writeOp : readOp;

  context.report({
    code: DIAGNOSTIC_CODES.readWriteTypedPath,
    severity: "error",
    message: DIAGNOSTIC_MESSAGES.readWriteTypedPath(first, second),
    span: allowOpsSpan(directive, context.source),
    label: DIAGNOSTIC_LABELS.readWriteTypedPath,
    help: [...DIAGNOSTIC_HELP.readWriteTypedPath()],
  });
}

/** The span from the first operation to the last, excluding `allow` and `:`. */
function allowOpsSpan(directive: AllowDirective, source: string | undefined): Span {
  if (source === undefined) {
    return directive.span;
  }

  let offset = directive.span.start + "allow".length;
  offset = skipTrivia(source, offset, directive.span.end);
  const start = offset;
  let end = start;

  while (offset < directive.span.end) {
    const character = source[offset];

    if (character === ":" || character === ";") {
      break;
    }

    if (character === " " || character === "\t" || character === "\r" || character === "\n") {
      offset += 1;
      continue;
    }

    if (character === "/" && source[offset + 1] === "/") {
      offset = skipComment(source, offset, directive.span.end);
      continue;
    }

    offset += 1;
    end = offset;
  }

  return end > start ? { start, end } : directive.span;
}

function skipTrivia(source: string, offset: number, limit: number): number {
  while (offset < limit) {
    const character = source[offset];

    if (character === " " || character === "\t" || character === "\r" || character === "\n") {
      offset += 1;
      continue;
    }

    if (character === "/" && source[offset + 1] === "/") {
      offset = skipComment(source, offset, limit);
      continue;
    }

    break;
  }

  return offset;
}

function skipComment(source: string, offset: number, limit: number): number {
  offset += 2;

  while (offset < limit) {
    const character = source[offset];

    if (character === "\n" || character === "\r") {
      break;
    }

    offset += 1;
  }

  return offset;
}

function visitTypeRefs(types: TypeRef[], context: Context): void {
  for (const type of types) {
    visitTypeRef(type, context);
  }
}

function visitTypeRef(type: TypeRef, context: Context): void {
  switch (type.kind) {
    case "typeName":
      checkTypeName(type.name.name, type.span, context);
      return;
    case "literalType":
    case "error":
      return;
    case "inlineType":
      for (const field of type.fields) {
        if (field.kind !== "error") {
          visitField(field, context);
        }
      }
      for (const validation of type.validations) {
        if (validation.kind !== "error") {
          visitExpr(validation.body, context);
        }
      }
      return;
    case "tupleType":
      for (const element of type.elements) {
        if (element.kind !== "error") {
          visitTypeRefs(element.types, context);
        }
      }
      return;
    case "listType":
      visitTypeRef(type.element, context);
      return;
    case "legacyListType": {
      const element = typeRefText(type.element, context.source);

      context.report({
        code: DIAGNOSTIC_CODES.legacyList,
        severity: "warning",
        message: DIAGNOSTIC_MESSAGES.legacyList(element, type.size),
        span: type.span,
        label: DIAGNOSTIC_LABELS.legacyList(element, type.size),
        help: [DIAGNOSTIC_HELP.legacyList()],
      });
      visitTypeRef(type.element, context);
      return;
    }
    case "groupType":
      visitTypeRefs(type.types, context);
      return;
  }
}

function visitField(field: Field, context: Context): void {
  const raw = field.name.raw;

  if (raw.startsWith("'") || raw.startsWith('"')) {
    const name = field.name.name;
    let message: string | null = null;

    if (name.includes("/")) {
      message = DIAGNOSTIC_MESSAGES.invalidFieldNameSlash(name);
    } else if (/^\.*$/.test(name)) {
      message = DIAGNOSTIC_MESSAGES.invalidFieldNamePeriods(name);
    } else if (name.length >= 4 && name.startsWith("__") && name.endsWith("__")) {
      message = DIAGNOSTIC_MESSAGES.invalidFieldNameReserved(name);
    }

    if (message !== null) {
      context.report({
        code: DIAGNOSTIC_CODES.invalidFieldName,
        severity: "error",
        message,
        span: field.name.span,
      });
    }
  }

  if (field.const) {
    context.report({
      code: DIAGNOSTIC_CODES.legacyConst,
      severity: "warning",
      message: DIAGNOSTIC_MESSAGES.legacyConst,
      span: constKeywordSpan(field, context.source),
      label: DIAGNOSTIC_LABELS.legacyConst,
      help: [DIAGNOSTIC_HELP.legacyConst()],
    });
  }

  visitTypeRefs(field.types, context);
}

/** The `const` keyword span, falling back to the whole field when unavailable. */
function constKeywordSpan(field: Field, source: string | undefined): Span {
  if (source === undefined) {
    return field.span;
  }

  let offset = skipTrivia(source, field.name.span.end, field.span.end);

  if (source[offset] === "?") {
    offset = skipTrivia(source, offset + 1, field.span.end);
  }

  if (source[offset] !== ":") {
    return field.span;
  }

  offset = skipTrivia(source, offset + 1, field.span.end);

  if (!source.startsWith("const", offset)) {
    return field.span;
  }

  const next = source[offset + "const".length];

  if (next !== undefined && /[A-Za-z0-9_$]/.test(next)) {
    return field.span;
  }

  return { start: offset, end: offset + "const".length };
}

function typeRefText(type: TypeRef, source: string | undefined): string {
  if (source !== undefined) {
    return source.slice(type.span.start, type.span.end).trim();
  }

  switch (type.kind) {
    case "typeName":
      return type.name.name;
    case "literalType":
      return type.value;
    case "inlineType":
      return "{ ... }";
    case "tupleType":
      return "[...]";
    case "listType":
      return `${typeRefText(type.element, source)}[]`;
    case "legacyListType":
      return `${typeRefText(type.element, source)}[${type.size}]`;
    case "groupType":
      return `(${type.types.map((child) => typeRefText(child, source)).join(" | ")})`;
    case "error":
      return "";
  }
}

function checkTypeName(name: string, span: Span, context: Context): void {
  if (name === "number") {
    context.report({
      code: DIAGNOSTIC_CODES.bannedNumber,
      severity: "error",
      message: DIAGNOSTIC_MESSAGES.bannedNumber,
      span,
      label: DIAGNOSTIC_LABELS.bannedNumber,
      help: [DIAGNOSTIC_HELP.bannedNumber()],
    });
    return;
  }

  if (PRIMITIVES.has(name) || context.aliases.has(name)) {
    return;
  }

  context.report({
    code: DIAGNOSTIC_CODES.unknownType,
    severity: "error",
    message: DIAGNOSTIC_MESSAGES.unknownType(name),
    span,
    label: DIAGNOSTIC_LABELS.unknownType,
    help: [DIAGNOSTIC_HELP.unknownType(name)],
  });
}

function visitExpr(expr: Expr, context: Context): void {
  switch (expr.kind) {
    case "number":
      if (expr.numberKind === "int" && !Number.isSafeInteger(expr.value)) {
        const text =
          context.source?.slice(expr.span.start, expr.span.end).trim() ?? String(expr.value);

        context.report({
          code: DIAGNOSTIC_CODES.unsafeInteger,
          severity: "error",
          message: DIAGNOSTIC_MESSAGES.unsafeInteger,
          span: expr.span,
          label: `found \`${text}\``,
          found: text,
          help: [DIAGNOSTIC_HELP.unsafeInteger()],
        });
      }
      return;
    case "string":
    case "boolean":
    case "null":
    case "var":
    case "error":
      return;
    case "group":
      visitExpr(expr.expr, context);
      return;
    case "unary":
      visitExpr(expr.operand, context);
      return;
    case "binary":
      visitExpr(expr.left, context);
      visitExpr(expr.right, context);
      return;
    case "ternary":
      visitExpr(expr.cond, context);
      visitExpr(expr.then, context);
      visitExpr(expr.else, context);
      return;
    case "call":
      for (const argument of expr.args) {
        visitExpr(argument, context);
      }
      return;
    case "index":
      visitExpr(expr.object, context);
      visitExpr(expr.index, context);
      if (expr.rangeEnd !== null) {
        visitExpr(expr.rangeEnd, context);
      }
      return;
    case "list":
      for (const element of expr.elements) {
        visitExpr(element, context);
      }
      return;
    case "map":
      for (const entry of expr.entries) {
        if (entry.kind !== "error") {
          visitExpr(entry.value, context);
        }
      }
      return;
    case "path":
      for (const part of expr.parts) {
        if (part.kind === "pathInterpolation") {
          visitExpr(part.expr, context);
        }
      }
      return;
  }
}
