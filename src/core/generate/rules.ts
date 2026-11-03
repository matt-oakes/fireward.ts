import type {
  AllowDirective,
  Field,
  File,
  FunctionDef,
  InlineType,
  LetBinding,
  MatchDef,
  NodeOrError,
  OptionVar,
  PathBodyItem,
  PathPart,
  TopLevel,
  TupleElement,
  TypeRef,
  Validation,
  ValidationMethod,
} from "../ast.js";
import { InternalCompilerError } from "../diagnostics.js";
import { printExpression } from "../printer.js";

export type GenerateRulesOptions = {
  /**
   * Emit the `rules_version` + `service cloud.firestore` wrapper.
   *
   * Internal seam for the parity suite: upstream's `RuleGeneratorSpec` mostly
   * called `generate False`, which omits the wrapper. Option variables still
   * leave their blank body lines, as upstream did. The public `compile` always
   * wraps (open question 2).
   */
  wrap?: boolean;
};

/**
 * Generate Firestore rules.
 *
 * This mirrors upstream `RuleGenerator` at
 * `ac14c5fa21596a10a15ede30a7b7fb737a4aee8d`, including its output quirks:
 * two-space indentation, blank lines that carry indentation, `is____X` type
 * functions, and no trailing newline.
 */
export function generateRules(ast: File, options: GenerateRulesOptions = {}): string {
  const wrap = options.wrap ?? true;
  const printer = new CodePrinter();

  if (wrap) {
    const optionVars = ast.declarations.filter(isOptionVar).filter(isUserOptionVar);

    printer.lines([
      () => printer.print("rules_version = '2';"),
      ...optionVars.map((option) => () => printOptionVar(printer, option)),
    ]);
    printer.return();
    printer.print("service cloud.firestore {");
    printer.indent();
    printer.return();
    printer.print("match /databases/{database}/documents {");
    printer.indent();
    printer.return();
    printTopLevels(printer, ast.declarations);
    printer.deindent();
    printer.return();
    printer.print("}");
    printer.deindent();
    printer.return();
    printer.print("}");
  } else {
    printTopLevels(printer, ast.declarations);
  }

  return printer.toString();
}

function isOptionVar(declaration: TopLevel): declaration is OptionVar {
  return declaration.kind === "option";
}

function isUserOptionVar(option: OptionVar): boolean {
  return option.name.name !== "rules_version";
}

function printOptionVar(printer: CodePrinter, option: OptionVar): void {
  printer.print(`${option.name.name} = ${option.value.raw};`);
}

function printTopLevels(printer: CodePrinter, declarations: TopLevel[]): void {
  printer.lines(declarations.map((declaration) => () => printTopLevel(printer, declaration)));
}

function printTopLevel(printer: CodePrinter, declaration: TopLevel): void {
  switch (declaration.kind) {
    case "option":
      // Upstream emits an empty body line for each option variable; the value
      // itself is printed in the wrapper preamble.
      printer.print("");
      return;
    case "function":
      printFunction(printer, declaration);
      return;
    case "match":
      printPath(printer, declaration);
      return;
    case "typeAlias":
      printTypeFunction(printer, declaration.name.name, declaration.definition);
      return;
    case "error":
      throw new InternalCompilerError("cannot generate rules from an error node");
  }
}

function printFunction(printer: CodePrinter, definition: FunctionDef): void {
  const lets = definition.lets.map(expectNode);

  printFunctionBlock(
    printer,
    definition.name.name,
    definition.params.map((parameter) => parameter.name),
    lets,
    () => printer.print(printExpression(definition.body)),
  );
}

function printFunctionBlock(
  printer: CodePrinter,
  name: string,
  params: string[],
  lets: LetBinding[],
  body: () => void,
): void {
  printer.print(`function ${name}(${params.join(", ")}) {`);
  printer.indent();
  printer.return();
  printer.lines(
    lets.map((binding) => () => {
      printer.print(`let ${binding.name.name} = ${printExpression(binding.value)};`);
    }),
  );
  printer.printIf(lets.length > 0, () => printer.return());
  printer.print("return ");
  body();
  printer.print(";");
  printer.deindent();
  printer.return();
  printer.print("}");
}

/** Upstream's fixed path-type name: `is____` + `__PathType` (six underscores). */
const PATH_TYPE_NAME = "__PathType";

/** The path type check ANDed in front of write-ish directives. */
const PATH_TYPE_CONDITION = `${typeFuncName(PATH_TYPE_NAME)}(request.resource.data, resource==null ? null : resource.data)`;

function printPath(printer: CodePrinter, definition: MatchDef): void {
  printer.print("match /");
  printer.print(definition.parts.map(printPathPart).join("/"));
  printer.print(" {");
  printer.indent();
  printer.return();

  if (definition.type !== null) {
    printTypeFunction(printer, PATH_TYPE_NAME, definition.type);
    printer.return();
  }

  if (definition.type !== null && definition.body.length === 0) {
    printPathTypeWrite(printer);
  } else {
    const augment = definition.type !== null && definition.body.some(hasWriteOps);
    printer.lines(
      definition.body.map(
        (item) => () =>
          printPathBodyItem(
            printer,
            item,
            augment && hasWriteOps(item) ? PATH_TYPE_CONDITION : null,
          ),
      ),
    );
  }

  printer.deindent();
  printer.return();
  printer.print("}");
}

/** `allow write: if is______PathType(...);` for an empty typed path body. */
function printPathTypeWrite(printer: CodePrinter): void {
  printer.print(`allow write: if ${PATH_TYPE_CONDITION};`);
}

/** Upstream `hasWriteOps`: `delete` alone is not write-ish for augmentation. */
function hasWriteOps(item: PathBodyItem): boolean {
  return (
    item.kind === "allow" &&
    item.ops.some((op) => op === "write" || op === "create" || op === "update")
  );
}

function printPathPart(part: PathPart): string {
  switch (part.kind) {
    case "pathStatic":
      return part.name;
    case "pathVariable":
      return `{${part.name.name}}`;
    case "pathWildcard":
      return `{${part.name.name}=**}`;
    case "error":
      throw new InternalCompilerError("cannot generate a path from an error node");
  }
}

function printPathBodyItem(
  printer: CodePrinter,
  item: PathBodyItem,
  pathTypeCondition: string | null = null,
): void {
  switch (item.kind) {
    case "allow":
      printAllow(printer, item, pathTypeCondition);
      return;
    case "function":
      printFunction(printer, item);
      return;
    case "match":
      printPath(printer, item);
      return;
    case "error":
      throw new InternalCompilerError("cannot generate a path body from an error node");
  }
}

function printAllow(
  printer: CodePrinter,
  directive: AllowDirective,
  pathTypeCondition: string | null = null,
): void {
  printer.print(`allow ${directive.ops.join(", ")}: if `);

  if (pathTypeCondition !== null) {
    printer.print(`${pathTypeCondition} && (`);
    printAllowCondition(printer, directive);
    printer.print(")");
  } else {
    printAllowCondition(printer, directive);
  }

  printer.print(";");
}

function printAllowCondition(printer: CodePrinter, directive: AllowDirective): void {
  printer.print(directive.condition === null ? "true" : printExpression(directive.condition));
}

// ---------------------------------------------------------------------------
// Type functions
// ---------------------------------------------------------------------------

const PRIMITIVES = new Set([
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
 * A location inside the data being checked, mirroring upstream `NodeLoc`.
 *
 * `data` itself is `{ kind: "prop", parent: null, name: "data" }`; a field is
 * `{ kind: "prop", parent, name }`; a tuple index is `{ kind: "index", parent,
 * index }`.
 */
type NodeLoc =
  | { kind: "index"; parent: NodeLoc; index: number }
  | { kind: "prop"; parent: NodeLoc | null; name: string };

const DATA: NodeLoc = { kind: "prop", parent: null, name: "data" };
const PREV: NodeLoc = { kind: "prop", parent: null, name: "prev" };

function printTypeFunction(printer: CodePrinter, name: string, refs: TypeRef[]): void {
  printFunctionBlock(printer, typeFuncName(name), ["data", "prev"], [], () => {
    printer.linesWith(
      () => printer.print("|| "),
      refs.map((ref) => () => printRefCheck(printer, DATA, PREV, ref)),
    );
  });
}

function typeFuncName(name: string): string {
  return `is____${capitalize(name)}`;
}

function capitalize(name: string): string {
  return name.length === 0 ? "" : name.charAt(0).toUpperCase() + name.slice(1);
}

function address(loc: NodeLoc): string {
  switch (loc.kind) {
    case "index":
      return `${address(loc.parent)}[${loc.index}]`;
    case "prop":
      return loc.parent === null ? loc.name : `${address(loc.parent)}[${enquote(loc.name)}]`;
  }
}

/** Enquote a field name unless it already carries quotes (upstream `_enquote`). */
function enquote(name: string): string {
  const first = name.charAt(0);
  return first === "'" || first === '"' ? name : `'${name}'`;
}

function exists(loc: NodeLoc): string {
  switch (loc.kind) {
    case "index": {
      const parent = address(loc.parent);
      return `${exists(loc.parent)} && ${parent} is list && ${parent}.size() > ${loc.index}`;
    }
    case "prop":
      return loc.parent === null
        ? `${loc.name}!=null`
        : `${exists(loc.parent)} && '${loc.name}' in ${address(loc.parent)}`;
  }
}

function hasAny(parent: string, keys: string[]): string {
  return `${parent}.keys().hasAny([${keys.map(enquote).join(", ")}])`;
}

function hasAll(parent: string, keys: string[]): string {
  return `${parent}.keys().hasAll([${keys.map(enquote).join(", ")}])`;
}

function hasOnly(parent: string, keys: string[]): string {
  return `${parent}.keys().hasOnly([${keys.map(enquote).join(", ")}])`;
}

function printRefCheck(printer: CodePrinter, curr: NodeLoc, prev: NodeLoc, ref: TypeRef): void {
  switch (ref.kind) {
    case "literalType":
      printer.print(`${address(curr)} == ${ref.value}`);
      return;
    case "inlineType":
      printDefinitionCheck(printer, curr, prev, ref);
      return;
    case "listType":
      printer.print(`${address(curr)} is list`);
      return;
    case "groupType":
      printer.print("(");
      printer.indent();
      printer.return();
      printMultiRefCheck(printer, curr, prev, ref.types);
      printer.deindent();
      printer.return();
      // Upstream omits this closing paren; the rewrite fixes the invalid output
      // (open question 3).
      printer.print(")");
      return;
    case "tupleType":
      printTupleCheck(printer, curr, prev, ref.elements.map(expectNode));
      return;
    case "legacyListType":
      printTupleCheck(
        printer,
        curr,
        prev,
        Array.from({ length: ref.size }, () => ({ required: false, types: [ref.element] })),
      );
      return;
    case "typeName":
      printTypeNameCheck(printer, curr, prev, ref.name.name);
      return;
    case "error":
      throw new InternalCompilerError("cannot generate a type check from an error node");
  }
}

function printTypeNameCheck(
  printer: CodePrinter,
  curr: NodeLoc,
  prev: NodeLoc,
  name: string,
): void {
  if (PRIMITIVES.has(name)) {
    switch (name) {
      case "any":
        printer.print("true");
        return;
      case "null":
        // Upstream leaves a trailing space; the spec omits it (open question 4).
        printer.print(`${address(curr)} == null`);
        return;
      case "float":
        printer.print(`(${address(curr)} is float || ${address(curr)} is int)`);
        return;
      default:
        printer.print(`${address(curr)} is ${name}`);
        return;
    }
  }

  printer.print(
    `${typeFuncName(name)}(${address(curr)}, ${exists(prev)} ? ${address(prev)} : null)`,
  );
}

function printDefinitionCheck(
  printer: CodePrinter,
  parent: NodeLoc,
  prevParent: NodeLoc,
  definition: InlineType,
): void {
  const fields = definition.fields.map(expectNode);
  const validations = definition.validations.map(expectNode);

  if (validations.length > 0) {
    printer.print("(");
    printer.indent();
    printer.return();
    printer.linesWith(
      () => printer.print("&& "),
      validations.map((validation) => () => printValidation(printer, validation)),
    );
    printer.deindent();
    printer.return();
    printer.print(") ");
    printer.print("&& ");
  }

  printKeyPresenceCheck(printer, parent, fields);
  printer.return();

  if (fields.length > 0) {
    printer.print("&& ");
    printer.linesWith(
      () => printer.print("&& "),
      fields.map((field) => () => printFieldCheck(printer, parent, prevParent, field)),
    );
  }
}

function printValidation(printer: CodePrinter, validation: Validation): void {
  const methods = validation.methods.flatMap(expandValidationMethod);

  printer.linesWith(
    () => printer.print("&& "),
    methods.map((method) => () => printValidationItem(printer, method, validation.body)),
  );
}

/** `write` expands to create, update, delete in place, duplicates preserved. */
function expandValidationMethod(method: ValidationMethod): ValidationMethod[] {
  return method === "write" ? ["create", "update", "delete"] : [method];
}

function printValidationItem(
  printer: CodePrinter,
  method: ValidationMethod,
  body: Validation["body"],
): void {
  printer.print("( ");
  printer.print(`request.method != '${method}' || `);
  printer.print("( ");
  printer.print(printExpression(body));
  printer.print(" )");
  printer.print(" )");
}

function printKeyPresenceCheck(printer: CodePrinter, parent: NodeLoc, fields: Field[]): void {
  const requiredKeys = fields.filter((field) => field.required).map((field) => field.name.raw);
  const allKeys = fields.map((field) => field.name.raw);
  const checks: Array<() => void> = [];

  // `hasAll` is omitted when there are no required fields; `hasOnly` is always
  // emitted, even for an empty type (open question 5).
  if (requiredKeys.length > 0) {
    checks.push(() => printer.print(hasAll(address(parent), requiredKeys)));
  }
  checks.push(() => printer.print(hasOnly(address(parent), allKeys)));

  printer.linesWith(() => printer.print("&& "), checks);
}

function printFieldCheck(
  printer: CodePrinter,
  parent: NodeLoc,
  prevParent: NodeLoc,
  field: Field,
): void {
  const curr: NodeLoc = { kind: "prop", parent, name: field.name.raw };
  const prev: NodeLoc = { kind: "prop", parent: prevParent, name: field.name.raw };

  if (field.readonly || field.const) {
    printConstCheck(printer, curr, prev);
    printer.return();
    printer.print("&& ");
  }

  if (field.required) {
    printFormattedRefs(printer, curr, prev, field.types);
    return;
  }

  printer.print("(");
  printer.indent();
  printer.return();
  printer.print(`!${hasAny(address(parent), [field.name.raw])}`);
  printer.return();
  printer.print("|| ");
  printFormattedRefs(printer, curr, prev, field.types);
  printer.deindent();
  printer.return();
  printer.print(")");
}

function printFormattedRefs(
  printer: CodePrinter,
  curr: NodeLoc,
  prev: NodeLoc,
  refs: TypeRef[],
): void {
  if (refs.length === 1) {
    printRefLines(printer, curr, prev, refs);
    return;
  }

  printer.print("(");
  printer.indent();
  printer.return();
  printRefLines(printer, curr, prev, refs);
  printer.deindent();
  printer.line(() => printer.print(")"));
}

function printRefLines(printer: CodePrinter, curr: NodeLoc, prev: NodeLoc, refs: TypeRef[]): void {
  printer.linesWith(
    () => printer.print("|| "),
    refs.map((ref) => () => printRefCheck(printer, curr, prev, ref)),
  );
}

function printMultiRefCheck(
  printer: CodePrinter,
  curr: NodeLoc,
  prev: NodeLoc,
  refs: TypeRef[],
): void {
  if (refs.length === 1) {
    printRefLines(printer, curr, prev, refs);
    return;
  }

  printer.print("(");
  printer.indent();
  printer.return();
  printRefLines(printer, curr, prev, refs);
  printer.deindent();
  printer.line(() => printer.print(")"));
}

function printConstCheck(printer: CodePrinter, curr: NodeLoc, prev: NodeLoc): void {
  printer.print("(");
  printer.print(`!(${exists(prev)}) `);
  printer.print("|| ");
  printer.print(`${address(curr)}==${address(prev)} `);
  printer.print("|| ");
  printer.print(`${mapDiff(address(prev), address(curr))}.changedKeys().size() == 0`);
  printer.print(")");
}

function mapDiff(prev: string, next: string): string {
  return `${prev} is map && ${next} is map && ${next}.diff(${prev})`;
}

function printTupleCheck(
  printer: CodePrinter,
  curr: NodeLoc,
  prev: NodeLoc,
  elements: Array<Pick<TupleElement, "required" | "types">>,
): void {
  const maxSize = elements.length;
  const minSize = minimumTupleSize(elements);
  const addr = address(curr);

  printer.print("( ");
  printer.print(`${addr} is list `);
  printer.print("&& ");
  printer.print(`${addr}.size() <= ${maxSize}`);
  printer.print(" ");
  printer.print("&& ");
  printer.print(`${addr}.size() >= ${minSize}`);
  printer.indent();
  printer.return();
  printer.print("&& ");
  printer.linesWith(
    () => printer.print("&& "),
    elements.map((element, index) => () => printTupleElement(printer, curr, prev, element, index)),
  );
  printer.deindent();
  printer.return();
  printer.print(")");
}

function minimumTupleSize(elements: Array<Pick<TupleElement, "required">>): number {
  // Upstream: `length . dropWhile (not . required) . reverse`. The minimum is
  // the index after the last required element, so `[Y, Y?]` has min 1 and
  // `[Y?, Y]` has min 2.
  for (let index = elements.length - 1; index >= 0; index -= 1) {
    if (elements[index]!.required) {
      return index + 1;
    }
  }

  return 0;
}

function printTupleElement(
  printer: CodePrinter,
  curr: NodeLoc,
  prev: NodeLoc,
  element: Pick<TupleElement, "required" | "types">,
  index: number,
): void {
  const currElement: NodeLoc = { kind: "index", parent: curr, index };
  const prevElement: NodeLoc = { kind: "index", parent: prev, index };

  printer.print("(");
  printer.indent();
  printer.return();

  if (element.required) {
    printer.print(exists(currElement));
    printer.print(" ");
    printer.print("&& ");
  } else {
    // Upstream's double spaces are preserved (open question 38).
    printer.print(`!(${exists(currElement)}) `);
    printer.print("|| ");
    printer.print(" ");
    printer.print(`${address(currElement)} == null `);
    printer.print(" ");
    printer.print("|| ");
  }

  printMultiRefCheck(printer, currElement, prevElement, element.types);
  printer.deindent();
  printer.return();
  printer.print(")");
}

function expectNode<T extends { kind: string }>(node: NodeOrError<T>): T {
  if (node.kind === "error") {
    throw new InternalCompilerError("cannot generate rules from an error node");
  }
  return node as T;
}

/**
 * A faithful port of upstream `CodePrinter`.
 *
 * `return` appends a newline and the current indentation, so blank lines carry
 * trailing spaces exactly like upstream. `lines`/`linesWith` print nothing for
 * an empty list and never add a leading or trailing newline.
 */
class CodePrinter {
  private code = "";
  private level = 0;

  print(text: string): void {
    this.code += text;
  }

  return(): void {
    this.code += `\n${"  ".repeat(this.level)}`;
  }

  line(print: () => void): void {
    this.return();
    print();
  }

  indent(): void {
    this.level += 1;
  }

  deindent(): void {
    this.level = Math.max(0, this.level - 1);
  }

  lines(printers: Array<() => void>): void {
    this.linesWith(() => {}, printers);
  }

  linesWith(separator: () => void, printers: Array<() => void>): void {
    for (const [index, print] of printers.entries()) {
      if (index > 0) {
        this.return();
        separator();
      }
      print();
    }
  }

  printIf(condition: boolean, print: () => void): void {
    if (condition) {
      print();
    } else {
      this.print("");
    }
  }

  toString(): string {
    return this.code;
  }
}
