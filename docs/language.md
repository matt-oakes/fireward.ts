# The `.ward` language

A `.ward` file is Firestore security rules augmented with TypeScript-like type declarations. Fireward.ts compiles it to either Firestore rules (`--lang=rules`, the default) or TypeScript declarations (`--lang=typescript`).

The language is frozen at upstream `fireward` 2.0.19. This reference is adapted from the upstream readme, which is MIT licensed, © 2017–2020 Bijou Trouvaille. Deliberate differences from upstream are listed in the [deviation ledger](./deviations.md); the canonical grammar and diagnostics are in the [implementation spec](./spec.md).

## A complete example

```ward
rules_version = '2';

type Name = { first: string, last?: string }

type User = {
  name: Name | string
  age?: int
  readonly uid: string
  tags: string[]

  allow update: if data.age >= prev.age
}

function isOwner(userId) {
  let auth = request.auth;
  return auth != null && auth.uid == userId;
}

match /users/{userId} is User {
  allow read: true;
  allow create, update: if isOwner(userId);
  allow delete: false;
}
```

The rules generator emits the `service cloud.firestore` wrapper, the `rules_version = '2';` setting, one `is____User` validation function, and a `match /users/{userId}` block. The TypeScript generator emits the `Ward*` preamble plus `export type Name` and `export type User` declarations.

## File structure

A file is zero or more top-level declarations, in any order:

- **Option variables:** `name = 'value';` or `name = 123;`
- **Type aliases:** `type Name = ...`
- **Functions:** `function name(args) { ... }`
- **Match blocks:** `match /path/{id} is Type { ... }`

Semicolons after option variables, type aliases, `let` bindings, and `allow` directives are optional. A semicolon after a function's closing `}` is not accepted (it is leftover input, `FW202`). A function body is one expression; `return` is optional. Match blocks do not take a semicolon.

Fireward.ts always wraps the output in:

```
service cloud.firestore {
  match /databases/{database}/documents {
    ...
  }
}
```

It also always emits `rules_version = '2';`. A `rules_version` option in the source is ignored and replaced with `'2'`. Do not write the `service cloud.firestore` wrapper yourself; it is not part of the `.ward` grammar.

## Lexical rules

- **Whitespace:** spaces, tabs, `\r`, and `\n` separate tokens and are otherwise ignored.
- **Comments:** `//` starts a line comment that runs to the end of the line. There are no block comments. Comments are discarded and do not appear in generated output.
- **Identifiers:** start with an ASCII letter, `_`, or `$`; continue with letters, digits, `_`, or `$`. Field names may instead be quoted strings.
- **Strings:** single- or double-quoted. The only escape the lexer recognises is a backslash before the opening delimiter: `\'` inside a single-quoted string, `\"` inside a double-quoted string. A backslash before anything else is literal. The raw text, including its quotes, is preserved and printed unchanged. `\n` is not an escape. Unterminated strings are `FW100`.
- **Numbers:** integer literals are digits; float literals are digits, `.`, digits. There is no exponent notation, no leading `.`, and no trailing `.`. A `-` or `+` before a number is a unary operator, not part of the literal.
- **Path literals:** begin with `/`. Segments contain letters, digits, `_`, and `-`; `$(expr)` interpolates an expression. A path literal must have at least one segment.
- **Forbidden tokens:** `#`, `~`, `===`, `++`, `--`, and `**` are rejected with `FW201` wherever they appear in expression position. `===` gets a help line pointing at `==`.
- **BOM:** a UTF-8 byte-order mark is not stripped; it produces a syntax diagnostic at line 1, column 1.

## Types

### Primitive types

| `.ward` type | Firestore rules check             | TypeScript type           |
| ------------ | --------------------------------- | ------------------------- |
| `string`     | `is string`                       | `string`                  |
| `int`        | `is int`                          | `Types['number']`         |
| `float`      | `is float` (an `int` also passes) | `Types['number']`         |
| `bool`       | `is bool`                         | `boolean`                 |
| `timestamp`  | `is timestamp`                    | `Types['timestamp']`      |
| `latlng`     | `is latlng`                       | `WardGeoPoint`            |
| `map`        | `is map`                          | `Record<string, unknown>` |
| `list`       | `is list`                         | see lists below           |
| `null`       | `== null`                         | `null`                    |
| `any`        | always passes                     | `any`                     |

`number` is **not** a type: it is ambiguous between `int` and `float` and is rejected with `FW206`. Use one of those explicitly.

`list` is a rules primitive; the TypeScript generator falls through to `list<Types>` for it, matching upstream. Prefer `T[]` for typed lists.

### Type aliases and unions

```ward
type Phone = { number: int, country: int }
type Email = string
type Contact = Phone | Email
```

A type alias may be a union of any type references. Aliases are order-free, and recursive aliases are allowed. Unknown type names are `FW204`; duplicate declarations are `FW205`.

### Inline object types

```ward
type User = {
  name: { first: string, last?: string }
  age?: int
  readonly uid: string
  "ハロー・ワールド": string
}
```

- A field is required unless its name is followed by `?`. Optional is not the same as `null`: Firestore has no `undefined`.
- `readonly` means write-once. The first write is allowed; later writes are rejected. An update is also allowed when the previous document is `null` or the optional field was absent. `const` is the legacy spelling of `readonly` and still compiles, but warns with `FW302`.
- Fields may be separated by commas or just whitespace. A trailing comma is allowed.
- Field names may be quoted. Quoted names must not contain `/`, must not consist entirely of periods, and must not match `__.*__`; violations are `FW207`.
- Duplicate field names are not checked, matching upstream.

### Lists and tuples

```ward
type Lists = {
  tags: string[]          // a list; elements are not validated
  pair: [string, int]     // a 2-tuple; elements are validated
  maybe: [string, int?]   // the second element is optional
}
```

- `T[]` is an unvalidated list. The generated rules only check `is list`; the TypeScript type is `T[]`.
- `[T, U, ...]` is a tuple. Tuple elements are validated by index, and an element suffixed with `?` may be absent.
- `T[n]` is the legacy fixed-length list syntax. It desugars to an `n`-tuple of optional elements and still compiles, but warns with `FW301`. `n` must be between 1 and 12; outside that range is a syntax error. Prefer `[T, T, T]` or `T[]`.

### Literal types

Literal types may be mixed with other types in a union:

```ward
type Status = "draft" | "published" | "archived"
type Answer = true | false | 42 | 2.5
```

Supported literals are `true`, `false`, quoted strings, and numbers. Upstream's raw-string normalisation is preserved: a leading `-` is ignored (`-3` becomes `3`), and `.5` becomes `0.5`. Literal types are not parsed as numbers.

### Type validation expressions

A type definition — including an inline or nested object — may end with one or more validation expressions:

```ward
type Post = {
  title: string
  body: string
  published: bool

  allow create: if data.published == false
  allow update: if data.title.size() > 0 && prev.title != data.title
  allow write: if request.time > 0
}
```

- The syntax is `allow method1, method2: if <expression>`. `if` is optional.
- Allowed methods are `create`, `update`, `delete`, and `write`. `write` expands to `create`, `update`, and `delete`.
- `data` refers to the incoming data for this type; `prev` refers to the previously stored data. `data` is `null` on deletes; `prev` is `null` on creates.
- Multiple validations are combined with logical AND, as are validations and the generated type checks.
- If a method has no validation, it passes type validation. Route conditions and other checks still apply.
- `read`, `get`, and `list` are not valid validation methods.
- Validations are ignored by the TypeScript generator; they exist only in the rules.

### Type mapping and input/output generics

The generated TypeScript uses a generic parameter so the same type can describe data read from Firestore and data written to it:

```ts
export type FirewardTypes = FirewardInput | FirewardOutput;

export type User<Types extends FirewardTypes = FirewardTypes> = {
  name: string;
  age?: Types["number"];
};
```

`FirewardOutput` describes values that come out of the database; `FirewardInput` allows sentinel values such as `FieldValue` and `Date` where the database accepts them. Use `User<FirewardInput>` or `User<FirewardOutput>` when you need one side only. `readonly`/`const` and validation expressions affect the rules only; the TypeScript output carries the field shape without a `readonly` modifier. The `WardFieldValue`, `WardTimestamp`, `WardGeoPoint`, `isTimestamp`, and `isGeoPoint` declarations at the top of every generated file are preserved byte-for-byte from upstream.

## Paths and rules

A match block assigns rules to a path:

```ward
match /users/{userId} is User {
  allow read: true;
  allow create, update: if request.auth != null;
  allow delete: false;
}
```

- The leading `/` after `match` is optional.
- Static segments start with a letter, digit, `_`, or `$`; they may contain `$`, `:`, and `-` after the first character.
- `{name}` binds a path variable; `{name=**}` binds a wildcard.
- A match block may contain `allow` directives, nested `match` blocks, and `function` definitions.

### Allow directives

```ward
allow read, get, list: true;
allow write: if request.auth != null;
allow create, update: if request.auth.uid == request.resource.data.ownerId;
allow delete: false;
```

- Operations are `read`, `get`, `list`, `write`, `create`, `update`, and `delete`.
- `read` is shorthand for `get` and `list`; `write` is shorthand for `create`, `update`, and `delete`.
- The condition is optional. `allow read;` means `allow read: if true;`.
- `if` after the colon is optional.
- Conditions are ordinary expressions (see below).

### Typed paths

A path with `is Type` gets a generated `is______PathType` function and a type check on its write operations:

```ward
match /users/{userId} is User {
  allow create, update: if request.auth != null;
}
```

The generator ANDs the path type check into each write-ish directive:

```
allow create, update: if is______PathType(request.resource.data, resource==null ? null : resource.data) && (request.auth != null);
```

- `create`, `update`, and `write` are write-ish for this purpose. `delete` is not: a delete has no incoming data to validate.
- If a typed path has an empty body, the generator adds `allow write: if is______PathType(...);` automatically.
- A typed path's `allow` directive may not mix read-ish operations (`read`, `get`, `list`) with write-ish operations (`write`, `create`, `update`). That is `FW203`, because the path type check reads `request.resource`, which does not exist on a read. Split the directive:

```ward
match /users/{userId} is User {
  allow read: true;
  allow create, update: if request.auth != null;
}
```

Untyped paths may still use `allow read, write: true;`.

## Functions

Functions may be declared at the top level or inside a match block:

```ward
function isOwner(userId) {
  let auth = request.auth;
  let uid = auth != null ? auth.uid : null;
  return uid == userId;
}
```

- Parameters are comma-separated identifiers.
- `let` bindings must come before the body. Each binding is `let name = expression;`.
- `let` names must be identifiers (not `true`, `false`, or `null`); `let a.b = ...` and `let a; = ...` are `FW208`.
- `return` is optional. The body is exactly one expression; multiple expressions are invalid.
- Calls use a dotted name: `isOwner(userId)`, `get(/databases/$(database)/documents/users/$(userId))`, `request.resource.data.name.size()`.
- Calls on arbitrary expressions are not accepted. A dotted chain after a call (`a.b().c()`) parses as `.` binary operators.

## Expressions

Expressions follow Firestore rules syntax, with the canonical printer described below.

| Form      | Examples                                                  |
| --------- | --------------------------------------------------------- |
| Literals  | `"text"`, `'text'`, `42`, `3.14`, `true`, `false`, `null` |
| Variables | `request`, `request.auth.uid`, `resource.data`            |
| Grouping  | `(a + b) * c`                                             |
| Unary     | `-x`, `+x`, `!x`                                          |
| Binary    | `a + b`, `a == b`, `a in b`, `a is string`, `a.b`         |
| Ternary   | `a ? b : c`                                               |
| Calls     | `get(path)`, `request.resource.data.tags.size()`          |
| Indexing  | `list[0]`, `text[1:3]`                                    |
| Lists     | `[1, 2, 3]`                                               |
| Maps      | `{ "key": value, other: 1 }`                              |
| Paths     | `/databases/$(database)/documents/users/$(userId)`        |

### Precedence

Precedence is correct and left-associative, using Firestore's precedence. From loosest to tightest:

1. `||`
2. `&&`
3. `==`, `!=`
4. `>`, `<`, `>=`, `<=`, `is`, `in`
5. `+`, `-`
6. `*`, `/`, `%`
7. unary `-`, `+`, `!`
8. member access, indexing, and calls, with `.` at the top

`? :` is right-associative and nests: `a ? b ? c : d : e`.

### Canonical printing

The generator prints expressions in a canonical form that matches upstream:

| Node               | Output                                       |
| ------------------ | -------------------------------------------- |
| group              | `(expr)`                                     |
| binary, except `.` | `left OP right` (spaces around the operator) |
| binary `.`         | `left.right` (no spaces)                     |
| unary              | `OP expr` (no space)                         |
| call               | `name(arg, arg)`                             |
| variable           | `name`                                       |
| string             | raw source text, including quotes            |
| number             | see the numeric model                        |
| boolean / null     | `true` / `false` / `null`                    |
| index              | `expr[index]` or `expr[start:end]`           |
| path               | `/part/part`, interpolation as `$(expr)`     |
| list               | `[a, b]`                                     |
| map                | `{ "key": value }` (spaces inside braces)    |
| ternary            | `cond ? then : else`                         |

Explicit parentheses are preserved. The printer never synthesises new parentheses, so the generated output is stable across reformatting.

### Expression restrictions

- Indexing is one postfix per atom: `a[0][1]` is not accepted.
- Map keys are bare `[A-Za-z0-9_]+` (printed double-quoted) or double-quoted strings. Single-quoted map keys are not accepted.
- Path literals may appear as call arguments without parentheses. Parentheses around a path are accepted but not required.
- A trailing `;` after an expression is consumed.
- There is no exponent notation, no `.5` expression literal, no block comments, no `\n` escapes, no `$` in raw map keys, and no `$` in path literal segments.

## Option variables

Option variables set Firestore rules options:

```ward
rules_version = '2';
my_option = 'value';
my_number = 42;
```

- Names use letters, digits, and underscores, starting with a letter or `_` (no `$`).
- Values are a quoted string or a run of digits.
- `rules_version` is always emitted as `'2'`; a user-provided value is ignored.
- Other option variables are emitted verbatim, in source order, after `rules_version`.
- Unknown option variables are preserved. No validation is performed on them.

## Comments

Line comments start with `//` and run to the end of the line:

```ward
// This is a comment.
type User = {
  name: string // Inline comments work too.
}
```

Comments are discarded; the AST has no trivia and generated output contains no comments. There are no block comments.

## Numeric model

Fireward.ts uses JavaScript's `number` (IEEE-754 double) for floats and exact safe integers for integer literals. This is a deliberate change from upstream's 32-bit Haskell `Float` (see [D18](./deviations.md#d18--numeric-model)).

- **Integer literals** are digits only. They must satisfy `Number.isSafeInteger`; otherwise the compiler reports `FW209`. Leading zeros are canonicalised: `007` prints as `7`.
- **Float literals** are digits, `.`, digits. They are parsed as JavaScript doubles with no float32 rounding.
- **Negative numbers** are unary operators. `- 3.5` and `-3.5` both print as `-3.5`.
- **Literal types** are raw strings and are not parsed as numbers; they keep upstream's normalisation (`.5` becomes `0.5`, a leading `-` is ignored).

Float printing is deterministic and shortest-round-trip:

- the output always contains a decimal point or an exponent, so `3.0` prints as `3.0`, not `3`;
- fixed notation is used for scientific exponents `-1` through `6`;
- outside that range, `e` notation is used with no `+` and no leading zeros in the exponent.

| Source       | Printed output |
| ------------ | -------------- |
| `0`          | `0`            |
| `0.0`        | `0.0`          |
| `3.0`        | `3.0`          |
| `3.14`       | `3.14`         |
| `0.1`        | `0.1`          |
| `0.01`       | `1.0e-2`       |
| `0.0001`     | `1.0e-4`       |
| `1000000.0`  | `1000000.0`    |
| `10000000.0` | `1.0e7`        |

There are no `NaN` or `Infinity` literals.

## Diagnostics

Fireward.ts reports structured diagnostics with stable codes, absolute source spans, source excerpts, carets, and optional `= help:` lines. All errors in a run are reported, in source order. Errors exit 1; warnings exit 0 and still write output.

| Code    | Severity | Meaning                                                               |
| ------- | -------- | --------------------------------------------------------------------- |
| `FW100` | error    | Generic syntax error                                                  |
| `FW101` | error    | Missing `:` after a field name or map key                             |
| `FW102` | error    | Missing `=` after a type name                                         |
| `FW201` | error    | Forbidden symbol (`#`, `~`, `===`, `++`, `--`, `**`)                  |
| `FW202` | error    | Expected a top-level declaration                                      |
| `FW203` | error    | Read and write operations share one `allow` directive on a typed path |
| `FW204` | error    | Unknown type name                                                     |
| `FW205` | error    | Duplicate type name                                                   |
| `FW206` | error    | Banned `number` type                                                  |
| `FW207` | error    | Invalid quoted field name                                             |
| `FW208` | error    | Invalid `let` name                                                    |
| `FW209` | error    | Integer literal outside the safe integer range                        |
| `FW301` | warning  | Legacy `T[n]` list syntax                                             |
| `FW302` | warning  | Legacy `const` spelling                                               |
| `FW900` | error    | Internal compiler error (a bug in Fireward.ts)                        |

Example:

```
error[FW203]: `read` and `write` cannot share one `allow` directive on a typed path
   ┌─ rules.ward:13:9
   │
13 │   allow read, write: true;
   │         ^^^^^^^^^^^ split into separate directives
   │
   = help: write `allow read: ...;` and `allow write: ...;` on separate lines
   = help: Fireward adds the path type check to write directives; it can't run on a read (upstream issue #37)
```

Diagnostics go to stderr. Generated output goes to stdout or the `-o` file. On errors, stdout is empty and an existing `-o` file is left untouched. Warnings are non-fatal: the output is written and the process exits 0.

Rendering details:

- line and column numbers are 1-based; columns count Unicode code points;
- long lines truncate around the span at 120 columns with `…`;
- tabs expand to 4 spaces, and wide characters use display width;
- multi-line spans use rustc-style underlines;
- each diagnostic gets its own frame; diagnostics are in source order with no cap;
- colour is used only when stderr is a TTY and `NO_COLOR` is unset.

## Differences from upstream

The language is source-compatible except for the new errors and warnings:

- `FW203`: read+write on a typed path is rejected. Split the directive.
- `FW204` / `FW205`: unknown and duplicate type names are errors.
- `FW208`: invalid `let` names are errors.
- `FW209`: unsafe integer literals are errors.
- `FW301` / `FW302`: legacy `T[n]` and `const` warn but still compile.
- The numeric model uses JavaScript doubles and exact safe integers; high-precision float literals may print differently.
- The CLI exits non-zero on compile errors and rejects unknown flags, positionals, conflicting input, and unknown languages.

Every difference, including its rationale and affected tests, is in the [deviation ledger](./deviations.md). Quirks that are preserved on purpose — the `is____X` and `is______PathType` names, the wrapper, the TypeScript preamble, spacing, blank lines, and the lack of a trailing newline — are listed there too.

## Licence and provenance

This reference is adapted from the upstream Fireward readme at commit [`ac14c5fa21596a10a15ede30a7b7fb737a4aee8d`](https://github.com/bijoutrouvaille/fireward/tree/ac14c5fa21596a10a15ede30a7b7fb737a4aee8d), which is MIT licensed, © 2017–2020 Bijou Trouvaille. The full MIT text and the upstream notice are in [LICENSE](../LICENSE). Ported fixtures retain their upstream provenance; see [test/backwards-compatibility/README.md](../test/backwards-compatibility/README.md).
