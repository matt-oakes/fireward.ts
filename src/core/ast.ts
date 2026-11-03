import type { Span } from "./source.js";

export type File = {
  kind: "file";
  declarations: TopLevel[];
  span: Span;
};

export type TopLevel = OptionVar | TypeAlias | FunctionDef | MatchDef | ErrorNode;

export type Identifier = {
  kind: "ident";
  name: string;
  raw: string;
  span: Span;
};

export type ErrorNode = {
  kind: "error";
  span: Span;
  expected?: string[];
};

export type NodeOrError<T> = T | ErrorNode;

export type OptionVar = {
  kind: "option";
  name: Identifier;
  value: { raw: string; kind: "string" | "number" };
  span: Span;
};

export type TypeAlias = {
  kind: "typeAlias";
  name: Identifier;
  definition: TypeRef[];
  span: Span;
};

export type FunctionDef = {
  kind: "function";
  name: Identifier;
  params: Identifier[];
  lets: NodeOrError<LetBinding>[];
  body: Expr;
  span: Span;
};

export type LetBinding = {
  kind: "let";
  name: Identifier;
  value: Expr;
  span: Span;
};

export type MatchDef = {
  kind: "match";
  parts: PathPart[];
  type: TypeRef[] | null;
  body: PathBodyItem[];
  span: Span;
};

export type PathPart =
  | { kind: "pathStatic"; name: string; span: Span }
  | { kind: "pathVariable"; name: Identifier; span: Span }
  | { kind: "pathWildcard"; name: Identifier; span: Span }
  | ErrorNode;

export type PathBodyItem = AllowDirective | MatchDef | FunctionDef | ErrorNode;

export type AllowDirective = {
  kind: "allow";
  ops: AllowOp[];
  condition: Expr | null;
  span: Span;
};

export type AllowOp = "read" | "get" | "list" | "write" | "create" | "update" | "delete";

export type TypeRef =
  | TypeName
  | LiteralType
  | InlineType
  | TupleType
  | ListType
  | LegacyListType
  | GroupType
  | ErrorNode;

export type TypeName = {
  kind: "typeName";
  name: Identifier;
  span: Span;
};

export type LiteralType = {
  kind: "literalType";
  value: string;
  literalKind: "string" | "number" | "boolean";
  span: Span;
};

export type InlineType = {
  kind: "inlineType";
  fields: NodeOrError<Field>[];
  validations: NodeOrError<Validation>[];
  span: Span;
};

export type TupleType = {
  kind: "tupleType";
  elements: NodeOrError<TupleElement>[];
  span: Span;
};

export type TupleElement = {
  kind: "tupleElement";
  required: boolean;
  types: TypeRef[];
  span: Span;
};

export type ListType = {
  kind: "listType";
  element: TypeRef;
  span: Span;
};

export type LegacyListType = {
  kind: "legacyListType";
  element: TypeRef;
  size: number;
  span: Span;
};

export type GroupType = {
  kind: "groupType";
  types: TypeRef[];
  span: Span;
};

export type Field = {
  kind: "field";
  name: Identifier;
  required: boolean;
  readonly: boolean;
  const: boolean;
  types: TypeRef[];
  span: Span;
};

export type Validation = {
  kind: "validation";
  methods: ValidationMethod[];
  body: Expr;
  span: Span;
};

export type ValidationMethod = "create" | "update" | "delete" | "write";

export type Expr =
  | { kind: "string"; raw: string; span: Span }
  | { kind: "number"; value: number; numberKind: "int" | "float"; span: Span }
  | { kind: "boolean"; value: boolean; span: Span }
  | { kind: "null"; span: Span }
  | { kind: "var"; name: string; span: Span }
  | { kind: "group"; expr: Expr; span: Span }
  | { kind: "unary"; op: "-" | "+" | "!"; operand: Expr; span: Span }
  | { kind: "binary"; op: BinOp; left: Expr; right: Expr; span: Span }
  | { kind: "ternary"; cond: Expr; then: Expr; else: Expr; span: Span }
  | { kind: "call"; name: string; args: Expr[]; span: Span }
  | { kind: "index"; object: Expr; index: Expr; rangeEnd: Expr | null; span: Span }
  | { kind: "list"; elements: Expr[]; span: Span }
  | { kind: "map"; entries: NodeOrError<MapEntry>[]; span: Span }
  | { kind: "path"; parts: NodeOrError<PathExprPart>[]; span: Span }
  | ErrorNode;

export type BinOp =
  | "||"
  | "&&"
  | "+"
  | "-"
  | "*"
  | "/"
  | "%"
  | "=="
  | "!="
  | ">"
  | "<"
  | ">="
  | "<="
  | "is"
  | "in"
  | ".";

export type MapEntry = {
  kind: "mapEntry";
  key: MapKey;
  value: Expr;
  span: Span;
};

export type MapKey = {
  kind: "mapKey";
  raw: string;
  quoted: boolean;
  span: Span;
};

export type PathExprPart =
  | { kind: "pathLiteral"; text: string; span: Span }
  | { kind: "pathInterpolation"; expr: Expr; span: Span }
  | ErrorNode;
