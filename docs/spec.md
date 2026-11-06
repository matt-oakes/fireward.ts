# Fireward.ts implementation spec

**Status:** accepted — implementation may start.
**Provenance:** synthesized from the wayfinder map [Map: the Fireward.ts rewrite](https://github.com/matt-oakes/fireward.ts/issues/1) and tickets #2–#6, 2026-11-02. The upstream reference is [bijoutrouvaille/fireward](https://github.com/bijoutrouvaille/fireward) at commit `ac14c5fa21596a10a15ede30a7b7fb737a4aee8d` (npm `fireward` 2.0.19).
**Normative hierarchy:** this spec and [the deviation ledger](./deviations.md) override everything else. The ported golden tests in `test/backwards-compatibility/` pin exact output. Upstream source at the commit above is the fallback for generator behaviour this spec does not spell out. The [upstream analysis](./research/fireward-upstream-analysis.md) is explanatory, not normative; where it disagrees with upstream source or fixtures, the source/fixtures win. ADRs record why; they do not override this spec.

> If implementation discovers a contradiction between this spec and the backwards compatibility tests, stop and reopen the map. Do not silently choose.

---

## 1. Scope

Fireward.ts is a pure-TypeScript reimplementation of Fireward: a compiler that turns a `.ward` file into Firestore security rules or matching TypeScript types. It is published as the npm package `fireward.ts`, with the binary name `fireward`, the same flags, and the same stdin→stdout shape as the original.

The rewrite exists to make the compiler maintainable, diagnosable, and extensible. The original is Haskell, distributed as native binaries behind an npm shim, dormant since 2021, and fails with one poorly-positioned error at a time — or silently generates broken rules. The rewrite fixes the diagnostics and the CLI footguns while preserving the language and the generated-output quirks.

### 1.1 Destination

A shipped `fireward.ts` 1.0.0 that is a semantic drop-in for `fireward` 2.0.19: the same `.ward` input produces functionally equivalent rules and types, the CLI accepts the same flags, and the rewrite's own test suite plus the ported backwards compatibility tests prove it.

### 1.2 Non-goals

- Syntax highlighting, an editor grammar, or an LSP server. The architecture must keep them possible; they are never built in this effort.
- New Firebase features beyond parity with `fireward` 2.0.19.
- The original's unchecked roadmap items: generic types, file imports, type intersections.
- Alternative target generators (Dart/Flutter models, other backends).
- Taking over the `fireward` npm package name.
- A docs site, playground, Docker image, or codemod.
- Formatting or linting `.ward` files.
- Semantic evaluation or type-checking of rule conditions beyond what the original does.

### 1.3 Backwards compatibility bar

**Semantic compatibility:** the same input produces functionally equivalent rules and types. Cosmetic output differences are allowed. **Generated-output quirks are preserved** — `is____X` naming, the canonical expression printer, the wrapper, the TS preamble, spacing, blank lines, and the absence of a trailing newline. **CLI footguns are fixed loudly** and every deliberate difference is recorded in [the deviation ledger](./deviations.md).

The backwards compatibility tests are the original's test suites, ported: the golden unit tests translated to vitest, the TypeScript e2e suite adopted with refreshed dependencies, and the 74 KB `smoke-test.ward` corpus as a large-file fixture. See §7.

---

## 2. Package and distribution

### 2.1 Package identity

| Field            | Value                                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `name`           | `fireward.ts`                                                                                                                   |
| `version`        | `0.1.0` during implementation; `1.0.0-beta.1` when the backwards compatibility tests are green; `1.0.0` after a soak (see §2.4) |
| `description`    | A TypeScript rewrite of Fireward. A tool to generate Firestore rules and TypeScript types.                                      |
| `license`        | MIT, with attribution to the original (see §2.5)                                                                                |
| `author`         | Matt Oakes `<hello@mattoakes.net>`                                                                                              |
| `type`           | `module`                                                                                                                        |
| `engines.node`   | `>=22`                                                                                                                          |
| `packageManager` | `pnpm@12.15.0`                                                                                                                  |
| `bin`            | `{ "fireward": "./dist/cli.js" }`                                                                                               |
| `files`          | `dist`, `README.md`, `LICENSE`                                                                                                  |
| `sideEffects`    | `false`                                                                                                                         |
| `publishConfig`  | `{ "access": "public", "provenance": true }`                                                                                    |

Add `repository`, `homepage`, `bugs`, and `keywords` pointing at `github.com/matt-oakes/fireward.ts`.

### 2.2 Build and exports

- The library is dual ESM/CJS with declarations: `main` → `./dist/index.cjs`, `module` → `./dist/index.mjs`, `types` → `./dist/index.d.cts`, and an `exports` map with `import`, `require`, and `types` conditions.
- The CLI is ESM only, built to `dist/cli.js` (the package is `"type": "module"`).
- `tsdown` builds `src/index.ts` and `src/cli/main.ts`; the library gets `dts: true` and source maps; the CLI needs no declarations.
- No runtime dependencies. The CLI uses Node built-ins (`node:util` `parseArgs`, `node:fs`, `node:process`). Tests and the e2e harness may use dev dependencies.
- `pnpm build` produces `dist/`; `dist/` stays git-ignored.

### 2.3 Public API

```ts
import type { Diagnostic, Severity, Span, File } from "fireward.ts";

parse(source: string, options?: { fileName?: string }): {
  ast: File;
  diagnostics: Diagnostic[];
};

compile(source: string, options: {
  language: "rules" | "typescript";
  fileName?: string;
}): {
  ast: File;
  diagnostics: Diagnostic[];
  output?: string;
};
```

- `parse` is the LSP/editor seam: source → AST + diagnostics, never throws for user errors.
- `compile` is the CLI seam: parse → validate → generate. `output` is present only when there are no error diagnostics. Warnings still generate output.
- `ast` is returned even when there are errors, so tooling can inspect partial trees.
- Internal invariant failures throw `InternalCompilerError` (a class exported from the package). The CLI catches it, renders `FW900`, and exits 70.
- `fileName` is attached to diagnostics when provided; the CLI passes the display name (`path` as given, `<stdin>`, or `<string>`).
- The API is experimental before 1.0.0 and stable from 1.0.0. No default export.

### 2.4 Versioning and release

- Implementation versions are `0.x` and are not published to `latest`.
- `1.0.0-beta.1` is published under the `beta` dist-tag once every backwards compatibility and e2e test is green on Node 22 and 24.
- `1.0.0` is published under `latest` after a soak of at least one week with no backwards compatibility regressions.
- `1.0.0` means **semantic parity with `fireward` 2.0.19**, not byte-identical output. The migration guide says this explicitly.
- After 1.0.0: a new error that rejects previously accepted input is a **major** change; a new warning is **minor**; a new feature is **minor**; a bug fix is **patch**.
- Release is triggered by a `v*` tag. The tag must match `package.json`'s `version`. The workflow publishes with `npm publish --provenance --access public` and creates a GitHub Release with generated notes. No `CHANGELOG.md` in v1; release notes live in GitHub Releases.

### 2.5 License and attribution

Add a `LICENSE` file with the MIT text for the rewrite (© 2026 Matt Oakes) and a notice preserving the original's MIT copyright (© 2017–2020 Bijou Trouvaille). `test/backwards-compatibility/README.md` records the upstream commit, the MIT attribution, and the ported/skipped/replaced table. Ported fixtures retain their upstream provenance.

---

## 3. CLI contract

### 3.1 Surface

```
fireward [options]

Input:
  -i, --input FILE       read from FILE ("-" for stdin)
  -s, --string STRING    read from STRING
  (default: stdin)

Output:
  -o, --output FILE      write to FILE ("-" for stdout)
  (default: stdout)
  -l, --lang LANG        rules (default) | typescript | ts
      --language LANG    alias for --lang

Other:
  -V, --version          print version
  -h, --help             show help
```

- `-l` accepts exactly `rules`, `typescript`, and `ts`. Case-sensitive.
- `-i` and `-s` are mutually exclusive. Repeating either is last-wins. Repeating `-o` or `-l` is last-wins.
- `--` ends option parsing. Anything after it is positional and is an error.
- Short options take their value as the next argument or attached (`-ifile.ward`); long options take `--input=file` or `--input file`. Clustering no-argument flags (`-hV`) is not supported.
- `-h` and `-V` are recognised during parsing and exit 0 immediately; other flags on the same command line are ignored once they are reached. An unknown flag before them still errors.
- No config files, no watch mode, no environment-variable configuration.

### 3.2 Input and output

- No `-i`/`-s`: read stdin. If stdin is a TTY, print a usage error and exit 2 rather than blocking. This is a deliberate CLI fix (D07).
- `-i -` reads stdin; `-o -` writes stdout. A literal file named `-` is not addressable in v1.
- Read and write UTF-8. Input may use `\n` or `\r\n`; output always uses `\n`.
- Generated output has **no trailing newline**, matching upstream. The CLI writes exactly the generated string.
- `-o` compiles fully before opening the output file. On compile errors the file is untouched. On warnings the file is written. Writes are atomic where the platform allows: write a temporary file in the target directory, then rename; clean up the temporary file on failure.
- stdout is empty on compile errors. Diagnostics and summaries go to stderr. On success, generated output goes to stdout (or `-o`); warnings still go to stderr.

### 3.3 Exit codes

| Code | Meaning                                                                                                                                                                   |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Success, including warnings-only runs. Output is written.                                                                                                                 |
| 1    | Compile errors. No output written; `-o` untouched.                                                                                                                        |
| 2    | Usage or I/O error (unknown flag, missing value, positional argument, conflicting input, unknown language, unreadable input, unwritable output, TTY stdin with no input). |
| 70   | Internal compiler error (`FW900`). This is a bug in Fireward.ts.                                                                                                          |

Exit 70 supersedes the earlier `FW9xx` exit-2 decision so CI can distinguish a broken `.ward` file from a broken compiler. The message contract for `FW900` is unchanged.

### 3.4 CLI errors

All CLI errors go to stderr, are lowercase, and have no trailing period. They are not diagnostic frames.

```
error: unknown option `--foo`
Run `fireward --help` for usage.
```

```
error: option `--input` requires a value
```

```
error: unexpected argument `foo`
```

```
error: `--input` and `--string` cannot be used together
```

```
error: unknown language `x`; expected `rules`, `typescript`, or `ts`
```

```
error: no input; pipe a .ward file or use `--input`/`--string`
```

```
error: could not read `rules.ward`: ENOENT: no such file or directory
error: could not write `firestore.rules`: EACCES: permission denied
```

Internal errors render the `FW900` frame, then a help line:

```
error[FW900]: internal compiler error
  = help: this is a bug; please report it at https://github.com/matt-oakes/fireward.ts/issues
```

No stack trace in normal output. The library's `InternalCompilerError` carries the original error for programmatic consumers.

### 3.5 Help and version

- `-h` prints the help text to **stdout** and exits 0. This is a deliberate fix (D03).
- `-V` prints the bare package version (for example `1.0.0`) to stdout and exits 0. It is not upstream's `2.0.19`.
- Help text includes usage, the flag table, exit codes, and two examples:

```
fireward -i rules.ward > firestore.rules
fireward -i rules.ward --lang=typescript > types.ts
```

### 3.6 Colour

Diagnostics use ANSI colour only when stderr is a TTY and `NO_COLOR` is unset. There is no `--color` flag in v1. Colour is never emitted into `-o` output or stdout.

---

## 4. Language

The language is frozen at upstream 2.0.19. The grammar below is the contract; the ported `ExprParserSpec` and `RuleParserSpec` tests pin the accepted language. Where this section and the upstream fixtures disagree, the fixtures win (and the spec is corrected).

### 4.1 Lexical rules

- **Whitespace:** spaces, tabs, `\r`, `\n`. Whitespace is allowed wherever a token boundary is shown.
- **Comments:** `//` to end of line. No block comments. Comments are discarded; the AST has no trivia.
- **Identifiers:** start with an ASCII letter, `_`, or `$`; continue with letters, digits, `_`, or `$`. Field names may instead be quoted strings.
- **Strings:** single- or double-quoted. The only escape the lexer recognises is backslash followed by the opening delimiter (`\'` inside `'…'`, `\"` inside `"…"`). A backslash before any other character is literal. The raw text, including quotes, is preserved in the AST and printed unchanged. Unterminated strings are `FW100`.
- **Numbers:** integer literals are digits. Float literals are digits, `.`, digits. No exponent notation, no leading `.`, no trailing `.`. A `-`/`+` before a number is a unary operator (see §4.5), not part of the literal. The one exception is literal _types_, which accept a leading `-` (ignored), `.5` (normalised to `0.5`), and `3.14` as raw literal text.
- **Path literals:** begin with `/`; segments are letters, digits, `_`, `-`; `$(expr)` interpolates an expression. A path literal must have at least one segment.
- **Forbidden tokens:** `#`, `~`, `===`, `++`, `--`, `**` are rejected with `FW201` wherever they appear in expression position. `===` gets a specific help line pointing at `==`.
- **BOM:** a UTF-8 BOM is not stripped; it produces a syntax diagnostic at 1:1. Document this in the migration guide if it matters to Windows users.

### 4.2 File grammar

A file is zero or more top-level declarations, in any order:

```
file        := topLevel*
topLevel    := optionVar | typeAlias | functionDef | matchDef
optionVar   := IDENT "=" (STRING | DIGIT+) ";"?
typeAlias   := "type" IDENT "=" typeUnion ";"?
functionDef := "function" IDENT "(" (IDENT ("," IDENT)*)? ")" "{" letBinding* "return"? expr ";"? "}"
letBinding  := "let" IDENT "=" expr ";"?
matchDef    := "match" "/"? pathPart ("/" pathPart)* ("is" typeUnion)? "{" pathBodyItem* "}"
```

- `optionVar` names use letters/digits/underscore, starting with a letter or `_` (no `$`). Values are a quoted string or a run of digits.
- `functionDef` bodies are exactly one expression. `let` bindings precede the body. `return` is optional. A missing body is an error.
- `matchDef` has an optional leading `/`; at least one path part; an optional `is` type; a body of `allow` directives, nested `match` blocks, and `function` definitions.

### 4.3 Path grammar

```
pathPart    := static | variable | wildcard
static      := [A-Za-z0-9_$] [A-Za-z0-9_$:-]*
variable    := "{" IDENT "}"
wildcard    := "{" IDENT "=**" "}"
```

- Static segments may contain `:` and `-` after the first character.
- `{name}` binds a path variable; `{name=**}` binds a wildcard.
- Path bodies:

```
pathBodyItem := allowDirective | matchDef | functionDef
allowDirective := "allow" allowOp ("," allowOp)* (":" "if"? expr)? ";"?
allowOp := "read" | "get" | "list" | "write" | "create" | "update" | "delete"
```

- An `allow` with no condition defaults to `true`.
- `write` is the shorthand for create/update/delete in type validations; in path directives it is a write-ish operation for type augmentation (see §5.4).

### 4.4 Type grammar

```
typeUnion    := typeRef ("|" typeRef)*
typeRef      := listType | groupedType | atomType
groupedType  := "(" typeUnion ")"
listType     := (groupedType | atomType) "[" (DIGIT+)? "]"
atomType     := literalType | typeName | inlineType | tupleType
tupleType    := "[" tupleElement ("," tupleElement)* "]"
tupleElement := typeUnion "?"?
inlineType   := "{" field* validation* "}"
field        := "readonly"? (IDENT | STRING) "?"? ":" "const"? typeUnion
validation   := "allow" validationMethod ("," validationMethod)* ":" "if"? expr
validationMethod := "create" | "update" | "delete" | "write"
literalType  := "true" | "false" | STRING | "-"? (DIGIT+ ("." DIGIT+)? | "." DIGIT+)
```

- Fields and validations may be separated by optional commas; a trailing comma is allowed. This matches upstream's `manywith (optional ",")` shape.
- `T[]` is an unvalidated list. `T[n]` is the legacy fixed-length list, 1 ≤ n ≤ 12, desugared to an n-tuple. It still compiles but warns (`FW301`).
- `readonly` and `const` are both write-once; `const` is the legacy spelling and warns (`FW302`). The AST keeps them separate so the warning can be precise.
- A field is required unless suffixed with `?`. `?` is distinct from `null`.
- Quoted field names are validated: no `/`, not entirely periods, not matching `__.*__`. Violations are `FW207`.
- Inline types may nest arbitrarily. Validations come after fields, use `data` (incoming) and `prev` (stored), and AND-combine. `write` expands to create+update+delete. `read`/`get`/`list` are not valid validation methods.
- Primitives: `list string bool timestamp null int float map any latlng`. `number` is banned (`FW206`) because it is ambiguous.
- Type names are order-free and may be recursive. Unknown names are `FW204`; duplicate declarations are `FW205`.
- Literal types preserve upstream's raw-string normalisation: a leading `-` is ignored (`-3` becomes `3`), `.5` becomes `0.5`, `true`/`false` and quoted strings are preserved.

### 4.5 Expression grammar

```
expr        := ternary
ternary     := binary ("?" expr ":" expr)?
binary      := unary (binOp unary)*        // precedence-correct, see §4.6
unary       := ("-" | "+" | "!") unary | postfix
postfix     := atom ("[" expr (":" expr)? "]")?
atom        := literal | list | map | path | "(" expr ")" | call | var
literal     := STRING | number | "true" | "false" | "null"
number      := DIGIT+ ("." DIGIT+)?
list        := "[" (expr ("," expr)*)? "]"
map         := "{" (mapEntry ("," mapEntry)*)? "}"
mapEntry    := mapKey ":" expr
mapKey      := [A-Za-z0-9_]+ | '"' … '"'
call        := dottedName "(" (callArg ("," callArg)*)? ")"
callArg     := path | expr
path        := "/" pathSegment ("/" pathSegment)*
pathSegment := [A-Za-z0-9_-]+ | "$(" expr ")"
var         := dottedName
dottedName  := IDENT ("." IDENT)*
binOp       := "||" | "&&" | "==" | "!=" | ">" | "<" | ">=" | "<="
             | "is" | "in" | "+" | "-" | "*" | "/" | "%" | "."
```

- `-`, `+`, and `!` are unary operators; numeric literals themselves are non-negative. `- 3.5` and `-3.5` both parse as unary minus applied to `3.5`, and print as `-3.5`.
- `? :` is right-associative and nests: `a ? b ? c : d : e`.
- Indexing is one postfix per atom, matching upstream. `a[0][1]` is not accepted.
- Calls require a dotted name; calls on arbitrary expressions are not accepted. A dotted chain after a call (`a.b().c()`) parses as `.` binary operators.
- Map keys are raw `[A-Za-z0-9_]+` (printed double-quoted) or double-quoted strings. Single-quoted map keys are not accepted.
- Path literals may appear as call arguments without parentheses. Parentheses around a path are accepted but not required.
- A trailing `;` after an expression is consumed.

### 4.6 Precedence

Precedence-correct, left-associative, using Firestore's precedence, loosest to tightest:

1. `||`
2. `&&`
3. `==`, `!=`
4. `>`, `<`, `>=`, `<=`, `is`, `in`
5. `+`, `-`
6. `*`, `/`, `%`
7. unary `-`, `+`, `!`
8. member/index/call, with `.` at the top

This differs from upstream's flat right-associative chain internally (ADR-0002), but the canonical printer is order-preserving and never synthesises parentheses, so generated output is unchanged. Source grouping nodes preserve explicit parentheses.

### 4.7 Canonical expression form

The printer mirrors upstream `ExprPrinter`:

| Node               | Output                                       |
| ------------------ | -------------------------------------------- |
| group              | `(` expr `)`                                 |
| binary, except `.` | `left OP right` (spaces around the operator) |
| binary `.`         | `left.right` (no spaces)                     |
| unary              | `OP expr` (no space)                         |
| call               | `name(arg, arg)`                             |
| var                | `name`                                       |
| string             | raw source text, including quotes            |
| number             | see §4.8                                     |
| boolean / null     | `true` / `false` / `null`                    |
| index              | `expr[index]` or `expr[start:end]`           |
| path               | `/part/part`, interpolation as `$(expr)`     |
| list               | `[a, b]`                                     |
| map                | `{ "key": value }` (spaces inside braces)    |
| ternary            | `cond ? then : else`                         |

This printer is the only module that knows canonical form. Generators print at the edge. The ported `ExprParserSpec` round-trip strings pin every case.

### 4.8 Numeric model

The rewrite uses JavaScript's `number` (IEEE-754 double) for float literals and exact safe integers for integer literals. This is a deliberate change from upstream's 32-bit Haskell `Float` (D18).

- **Integer literal:** digits only, parsed as `number`; must satisfy `Number.isSafeInteger`; otherwise `FW209`. Printed with `String(value)`. Leading zeros canonicalise (`007` → `7`).
- **Float literal:** digits `.` digits, parsed as `number`; no float32 rounding. Printed with a deterministic formatter:
  - shortest round-trip decimal representation;
  - always contains a decimal point or an exponent, so `3.0` prints as `3.0`, not `3`;
  - uses `e` notation outside the fixed range used by Haskell's `show` (`0.1` fixed, `0.01` exponential, `1000000.0` fixed, `10000000.0` exponential), with the same `1.0e-4`/`1.0e7` shape;
  - exponent has no `+` and no leading zeros.
- **Negative numbers:** unary nodes, printed with a leading `-`.
- **Literal types** are raw strings and are not parsed as numbers; they keep upstream's normalisation (`.5` → `0.5`, leading `-` ignored).

The formatter is a pure function with a fixture table covering `0`, `0.0`, `3.14`, `3 . 14`, `- 3.5`, `0.0001`, `10000000.0`, `1e21`-scale values, and the largest safe integer. No `NaN`/`Infinity` literals exist.

### 4.9 Semantic rules and validation

`validate.ts` runs after parsing and before generation. It reports:

| Code    | Severity | Rule                                                                                                                                                                                   |
| ------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FW203` | error    | A typed path's `allow` directive mixes read-ish (`read`, `get`, `list`) with write-ish (`write`, `create`, `update`) operations. `delete` is not read-ish or write-ish for this check. |
| `FW204` | error    | A type name is referenced but never declared.                                                                                                                                          |
| `FW205` | error    | A type name is declared more than once.                                                                                                                                                |
| `FW206` | error    | `number` appears in a type position.                                                                                                                                                   |
| `FW207` | error    | A quoted field name contains `/`, is entirely periods, or matches `__.*__`.                                                                                                            |
| `FW208` | error    | A `let` binding name is not an identifier.                                                                                                                                             |
| `FW209` | error    | An integer literal is outside the safe integer range.                                                                                                                                  |
| `FW301` | warning  | `T[n]` legacy list syntax is used.                                                                                                                                                     |
| `FW302` | warning  | `const` legacy spelling is used.                                                                                                                                                       |

- Read+write is narrowed to **typed** paths. Untyped `allow read, write` remains valid because it is valid Firestore and appears throughout the 74 KB corpus. This is a deliberate narrowing of the maintainer's broader stated plan (D14).
- Unknown/duplicate type names are errors because upstream emitted undefined or duplicate `is____X` functions, producing invalid rules.
- Invalid `let` names are errors because upstream parsed `let` names as expressions and could emit `let a.b = …`.
- Warnings are non-fatal: exit 0, output written, warnings on stderr.
- The validator never mutates the AST. It returns diagnostics only.

### 4.10 Preserved quirks and not-validated cases

These are intentional, matching upstream. Do not "fix" them without a ledger entry and an ADR.

- `rules_version = '2';` is always emitted. A user-provided `rules_version` is ignored and replaced with `'2'`.
- A typed path auto-adds `allow write: if is______PathType(...);` only when its body is empty; a non-empty read-only body is left unchanged.
- Other option variables are emitted verbatim, in source order, after `rules_version`.
- `is____X` type-check functions and `is______PathType` path-check functions (six underscores) are preserved.
- The wrapper, indentation (2 spaces), blank lines, `allow …: if …;` shape, and no trailing newline are preserved.
- The TS preamble is preserved byte-for-byte, including its comments and `WardFieldValue`/`WardTimestamp`/`WardGeoPoint` types.
- Comments are discarded; there is no formatter.
- Duplicate field names are not checked; upstream emits duplicate keys.
- Type aliases that shadow primitives are not checked; the alias is unreachable, matching upstream.
- Recursive type aliases are allowed and generate recursive checks, matching upstream.
- Unknown option variables are emitted verbatim.
- `read`/`get`/`list` are invalid in type validations (parser-level).
- Function bodies are one expression; multiple expressions are invalid.
- No block comments, exponent literals, `.5` expression literals, chained indexing, calls on non-name primaries, single-quoted map keys, `$` in raw map keys, `$` in path literal segments, or `\n` escapes in strings.
- No BOM stripping, no CRLF output, no Windows-specific path handling.
- No config files, watch mode, multiple outputs per invocation, Docker image, docs site, or codemod.

---

## 5. Architecture

### 5.1 Module map

```
src/
├── index.ts                  # public API: parse, compile, types
├── core/
│   ├── source.ts             # SourceFile, Span, line/column mapping
│   ├── ast.ts                # AST node types only; no behaviour
│   ├── diagnostics.ts        # Diagnostic, Severity, code registry
│   ├── parser/
│   │   ├── index.ts          # parse(source) -> { ast, diagnostics }
│   │   ├── cursor.ts         # char cursor, spans, token helpers
│   │   ├── expressions.ts    # expression grammar
│   │   ├── types.ts          # type grammar
│   │   ├── rules.ts          # top-level, path, function grammar
│   │   └── recovery.ts       # sync sets + hole nodes
│   ├── printer.ts            # canonical expression printer + number formatter
│   ├── validate.ts           # semantic checks + warnings
│   ├── generate/
│   │   ├── rules.ts          # rules generator
│   │   └── typescript.ts     # TS generator
│   └── compile.ts            # parse -> validate -> generate
└── cli/
    ├── main.ts               # bin entry: argv, IO, exit codes
    ├── args.ts               # flag parsing
    └── render.ts             # rustc-style diagnostic renderer
```

What each module owes the others:

- `source.ts` owns `SourceFile`, `Span`, and offset→line/column. No parser logic.
- `ast.ts` is pure types, importing only `Span`. No parser/generator imports.
- `diagnostics.ts` owns `Diagnostic`, `Severity`, and the stable code registry. No imports from parser/generators.
- `parser/` owns source → `{ ast, diagnostics }`. Never throws for user errors; internal invariant failures throw `InternalCompilerError`. No IO. Emits syntax diagnostics, forbidden symbols, and leftover-input errors; inserts holes on recovery.
- `printer.ts` owns expression AST → canonical string and the numeric formatter. Pure, mirrors upstream `ExprPrinter`, emits no diagnostics.
- `validate.ts` owns AST → diagnostics. Pure. Semantic checks only.
- `generate/*` owns AST → string. Pure, assumes a hole-free AST, never called when errors exist. Owns `is____X`, wrapper, path-type augmentation, TS preamble.
- `compile.ts` orchestrates `parse → validate → generate`, returns `{ ast, diagnostics, output? }`. AST returned even on errors; `output` only when no error diagnostics. Warnings still generate.
- `cli/` owns argv, stdin/stdout, file IO, exit codes, colour/TTY, rendering. Imports core; core never imports cli.
- `index.ts` re-exports `parse`, `compile`, `Diagnostic`, `Severity`, `Span`, AST types, and `InternalCompilerError`. The renderer stays in `cli/` for v1.

### 5.2 Pipeline

`parse → validate → generate`. Generation never runs on an AST with error diagnostics; warnings still generate. The parser never throws for user errors; the compile result carries the AST even on failure.

Recovery sync points: top-level starts, `;`, `}`, `,`, `)`, `]`. Recovery inserts `ErrorNode` holes so downstream code never sees un-modelled garbage. The parser reports the expected token set at the failure point; diagnostics use absolute spans.

### 5.3 AST

Every node carries `span: { start: number; end: number }` — absolute UTF-16 code unit offsets, half-open `[start, end)`. The renderer converts to Unicode code points for columns and display width.

```ts
type Span = { start: number; end: number };
type File = { kind: "file"; declarations: TopLevel[]; span: Span };
type TopLevel = OptionVar | TypeAlias | FunctionDef | MatchDef | ErrorNode;

type Identifier = { kind: "ident"; name: string; raw: string; span: Span };
type ErrorNode = { kind: "error"; span: Span; expected?: string[] };
type NodeOrError<T> = T | ErrorNode;

type OptionVar = {
  kind: "option";
  name: Identifier;
  value: { raw: string; kind: "string" | "number" };
  span: Span;
};
type TypeAlias = { kind: "typeAlias"; name: Identifier; definition: TypeRef[]; span: Span };
type FunctionDef = {
  kind: "function";
  name: Identifier;
  params: Identifier[];
  lets: NodeOrError<LetBinding>[];
  body: Expr;
  span: Span;
};
type LetBinding = { kind: "let"; name: Identifier; value: Expr; span: Span };
type MatchDef = {
  kind: "match";
  parts: PathPart[];
  type: TypeRef[] | null;
  body: PathBodyItem[];
  span: Span;
};

type PathPart =
  | { kind: "pathStatic"; name: string; span: Span }
  | { kind: "pathVariable"; name: Identifier; span: Span }
  | { kind: "pathWildcard"; name: Identifier; span: Span }
  | ErrorNode;

type PathBodyItem = AllowDirective | MatchDef | FunctionDef | ErrorNode;
type AllowDirective = { kind: "allow"; ops: AllowOp[]; condition: Expr | null; span: Span };
type AllowOp = "read" | "get" | "list" | "write" | "create" | "update" | "delete";

type TypeRef =
  | TypeName
  | LiteralType
  | InlineType
  | TupleType
  | ListType
  | LegacyListType
  | GroupType
  | ErrorNode;
type TypeName = { kind: "typeName"; name: Identifier; span: Span };
type LiteralType = {
  kind: "literalType";
  value: string;
  literalKind: "string" | "number" | "boolean";
  span: Span;
};
type InlineType = {
  kind: "inlineType";
  fields: NodeOrError<Field>[];
  validations: NodeOrError<Validation>[];
  span: Span;
};
type TupleType = { kind: "tupleType"; elements: NodeOrError<TupleElement>[]; span: Span };
type TupleElement = { kind: "tupleElement"; required: boolean; types: TypeRef[]; span: Span };
type ListType = { kind: "listType"; element: TypeRef; span: Span };
type LegacyListType = { kind: "legacyListType"; element: TypeRef; size: number; span: Span };
type GroupType = { kind: "groupType"; types: TypeRef[]; span: Span };

type Field = {
  kind: "field";
  name: Identifier;
  required: boolean;
  readonly: boolean;
  const: boolean;
  types: TypeRef[];
  span: Span;
};
type Validation = { kind: "validation"; methods: ValidationMethod[]; body: Expr; span: Span };
type ValidationMethod = "create" | "update" | "delete" | "write";

type Expr =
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

type BinOp =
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
type MapEntry = { kind: "mapEntry"; key: MapKey; value: Expr; span: Span };
type MapKey = { kind: "mapKey"; raw: string; quoted: boolean; span: Span };
type PathExprPart =
  | { kind: "pathLiteral"; text: string; span: Span }
  | { kind: "pathInterpolation"; expr: Expr; span: Span }
  | ErrorNode;
```

Conventions:

- **Holes:** `ErrorNode` appears in the main unions; `NodeOrError<T>` wraps array elements recovery can skip. Generators never see holes because compile stops on errors.
- **Trivia:** no comments or whitespace in the AST v1. The original discards comments; a formatter is out of scope. Spans let tools recover raw source between nodes.
- **Identifiers:** uniform `Identifier { name, raw, span }`. `name` is unquoted for diagnostics; `raw` is the exact source spelling, including quotes for quoted field names, for generators.
- **Raw vs canonical:** raw source text where the canonical printer preserves it (string literals, identifiers, path segments); parsed values where upstream canonicalises (numbers → value + int/float kind; map keys → raw + quoted flag; type literals → canonical text).
- **Legacy spellings:** `LegacyListType` for `T[n]`, `Field.readonly`/`Field.const` kept separate, `Validation.methods` stored as written including `write`. The validator warns on `T[n]` (FW301) and `const` (FW302); the generator desugars `T[n]` and expands `write`.
- **`let` names:** parsed as identifiers, not expressions. The rewrite rejects non-identifier names (FW208).
- **Numeric model:** `number` stores a JS number; `numberKind` distinguishes int/float for printing. Negative numbers are `unary` nodes.

### 5.4 Generator semantics

The ported goldens are the detailed spec. This section pins the shape; exact spacing and blank lines come from the goldens.

**Rules generator**

- Always emit `rules_version = '2';` first, then other option variables verbatim in source order.
- Wrap in:
  ```
  service cloud.firestore {
    match /databases/{database}/documents {
      …
    }
  }
  ```
- `type X = …` → `function is____X(data, prev) { return …; }`.
  - Object checks: `data.keys().hasAll([...])` + `data.keys().hasOnly([...])`.
  - Primitive checks: `data['a'] is string`; `float` → `(x is float || x is int)`; `null` → `x == null`; `any` → `true`; `latlng`/`timestamp`/`list`/`map`/`bool` → `x is T`.
  - User-type refs → `is____A(data['a'], prev!=null && 'a' in prev ? prev['a'] : null)`.
  - Literal types → `data['a'] == 'me'`.
  - Optional fields → `(!data.keys().hasAny(['b']) || <check>)`.
  - Unions → parenthesised `||` chains.
  - `readonly`/`const` → the `MapDiff` check from upstream.
  - Tuples → size bounds plus per-index existence/type checks.
  - Type validations → per-method `(request.method != 'create' || (<expr>))` terms ANDed in front of the key checks.
- `match … is T { … }` → emits `function is______PathType(data, prev) { … }` and augments every write/create/update `allow` with `is______PathType(request.resource.data, resource==null ? null : resource.data) && (<cond>)`. If the path has a type and an **empty** body, add `allow write: if is______PathType(...);`. A non-empty body with no write-ish directive is left unchanged — no auto-added write. Read-only directives pass through untouched. `delete` alone is not augmented.
- `function f(a,b) { let z = …; return …; }` → re-printed with normalised spacing; nested match blocks re-indent recursively.
- Directives print as `allow read, write: if <cond>;`.

**TS generator**

- Emit the hardcoded `stdTypes` preamble byte-for-byte.
- Emit only `type` declarations: `export type Name<Types extends FirewardTypes = FirewardTypes> = <type>`.
- Mapping: `int`/`float` → `Types['number']`; `timestamp` → `Types['timestamp']`; `latlng` → `WardGeoPoint`; `bool` → `boolean`; `map` → `Record<string, unknown>`; `null` → `null`; `any` → `any`; `string` → `string`; user types → `Name<Types>`; `T[]` → `T[]`; tuple → `[A, B?]`; grouped → `(A | B)`; literals preserved.
- Non-type top-level declarations produce blank lines, matching upstream's `joinLines` behaviour. The goldens pin this.

---

## 6. Diagnostics

### 6.1 Data model

```ts
type Severity = "error" | "warning";

type Diagnostic = {
  code: string; // stable FWxxx
  severity: Severity;
  message: string; // lowercase, no trailing period
  span: Span; // absolute UTF-16 offsets, half-open
  fileName?: string; // display name, when known
  label?: string; // text after the caret
  context?: string; // e.g. "in type `User` › field `profile`"
  expected?: string[]; // expected token set
  found?: string; // found token
  help?: string[]; // = help: lines
};
```

- Line/column are computed at render time from absolute offsets; never accumulated.
- Human output is 1-based; columns count Unicode code points; carets use display width (CJK/emoji wide, combining zero, tabs 4).
- `= expected:` is rendered only when the set has more than one alternative; a single expected token stays in the message.
- `context` is rendered as `= note:`; it is set for diagnostics inside type bodies (enclosing type/field path).
- The core returns structured diagnostics; the CLI renderer is a pure view over them.

### 6.2 Code registry

The full registry and message table is Appendix A. Summary:

- `FW1xx` syntax/parse: `FW100` generic, `FW101` missing `:`, `FW102` missing `=`.
- `FW2xx` semantic/validation: `FW201` forbidden symbol, `FW202` expected top-level declaration, `FW203` read+write on a typed path, `FW204` unknown type, `FW205` duplicate type, `FW206` banned `number`, `FW207` invalid field name, `FW208` invalid `let` name, `FW209` unsafe integer.
- `FW3xx` warnings: `FW301` `T[n]`, `FW302` `const`.
- `FW9xx` internal: `FW900`.

Codes are stable public API. New codes are additive; changing a code's meaning is a major change.

### 6.3 Message conventions

- Lowercase first letter, no trailing period.
- Backticks around code and tokens.
- Parser errors use `expected X, found Y` when there is one expected token; with multiple alternatives, the message is `unexpected Y` plus `= expected: …`.
- Extras: `= note:` (context), `= expected:` (alternative set), `= help:` (fix/explanation).
- Message wording is part of the diagnostics design; changes are user-facing and should be deliberate.

### 6.4 Rendering

Default presentation is rustc-style frames (variant A). Variant B (compact) is deferred as a future `--format=compact`; variant C (narrative) is dropped.

```
error[FW102]: expected `=` after type name
  ┌─ many-errors.ward:3:11
  │
3 │ type User {
  │           ^ found `{`
  │
  = help: type declarations look like `type User = { ... }`

warning[FW301]: `string[3]` is deprecated
  ┌─ many-errors.ward:9:9
  │
9 │   tags: string[3]
  │         ^^^^^^^^^ use a tuple: `[string, string, string]`
  │
  = help: `T[n]` was the old fixed-length list syntax; `T[]` is an unvalidated list, and `[T, T, T]` is a tuple

error[FW203]: `read` and `write` cannot share one `allow` directive on a typed path
   ┌─ many-errors.ward:13:9
   │
13 │   allow read, write: true;
   │         ^^^^^^^^^^^ split into separate directives
   │
   = help: write `allow read: ...;` and `allow write: ...;` on separate lines
   = help: Fireward adds the path type check to write directives; it can't run on a read (upstream issue #37)

error[FW201]: `===` is not allowed in .ward expressions
   ┌─ many-errors.ward:14:35
   │
14 │   allow read: if request.auth.uid === resource.data.ownerId;
   │                                   ^^^ use `==` instead
   │
   = help: Firestore rules have no strict-equality operator; `==` is the equality test

error: could not compile `many-errors.ward` (3 errors, 1 warning)
note: no rules or types were written
```

Rendering rules:

- No context lines; the enclosing-path note covers deep nesting.
- Long lines truncate around the span at 120 columns with `…`.
- Multi-line spans use rustc-style underline: first line to end, full middle lines, last line to start.
- Tabs expand to 4 spaces.
- Each diagnostic gets its own frame; same-line diagnostics are not stacked.
- Source order; all errors; no cap.
- Unicode box drawing (`┌─`, `│`, `›`); no `--ascii` flag.
- Colour: auto when stderr is a TTY; respect `NO_COLOR`; plain otherwise.
- Input display: path as given for `-i`; `<stdin>` for stdin; `<string>` for `-s`.

### 6.5 Output and exit contract

- Diagnostics go to **stderr**; generated rules/types go to **stdout** (or `-o`).
- On any error: exit 1, stdout empty, `-o` file untouched (never truncated/overwritten with a blank file), summary includes `note: no rules or types were written`.
- On warnings only: exit 0, output written, warnings on stderr.
- On internal errors (`FW900`): exit 70, with a "this is a bug; please report it" message.
- On usage/I/O errors: exit 2, no diagnostic frame.

### 6.6 Warning tier

- First-class severity; warnings are non-fatal: exit 0, generated output still written.
- Initial warnings: deprecated `T[n]` list syntax (`FW301`) and legacy `const` (`FW302`).
- `--deny-warnings` is future surface.

### 6.7 Deferred surface

- `--json` (structured diagnostics on stderr; generated output on stdout as usual). The prototype's data panel defines the shape; the LSP will use the core directly.
- `--deny-warnings`, `--max-errors=N`, `--context=N`, `--color=auto|always|never`, `--format=compact` (variant B).
- No `--ascii`, no `--quiet` in v1.
- The JSON schema details (file, range, severity, code, related information) and the LSP adapter's offset-to-UTF-16 mapping are deferred.

---

## 7. Compatibility and the backwards compatibility tests

### 7.1 Backwards compatibility bar

Semantic compatibility: same input, functionally equivalent rules and types. Cosmetic output differences are allowed, but generated-output quirks are preserved by default. The backwards compatibility tests judge equivalence; the deviation ledger records every intentional difference.

### 7.2 Deviation policy

- CLI footguns are fixed loudly (non-zero exit on compile errors, reject unknown flags, help to stdout, reject positionals, reject conflicting input, reject unknown languages, TTY stdin error, internal exit 70).
- Bug #37 becomes a compile error, narrowed to typed paths and read-ish/write-ish mixes (FW203).
- Generated-output quirks are preserved: `is____X`, `is______PathType`, canonical printer, wrapper, TS preamble, spacing, blank lines, no trailing newline.
- Every deliberate difference is in [docs/deviations.md](./deviations.md) with original behaviour, rewrite behaviour, rationale, and affected tests.

### 7.3 Backwards compatibility test strategy

- Port the upstream golden unit tests to vitest, preserving their **semantics** at all times. Rewrite them in vitest style; do not vendor Haskell.
- Port `ExprParserSpec`'s round-trip strings exactly; replace its error-position assertions with new diagnostics tests (those positions are the bug being fixed).
- Translate `RuleParserSpec`'s AST-equality tests to the new node shapes; replace its error assertions with diagnostics tests.
- Port `RuleGeneratorSpec` and `TSGeneratorSpec` exact-output goldens verbatim, including `is____X`, the wrapper, and the TS preamble.
- Adopt all nine e2e specs (~64 its) with refreshed dependencies and a patched harness; keep behavioural assertions (`assertSucceeds`/`assertFails`), not exact rule text.
- Use `smoke-test.ward` as a compile fixture (rules + TS) and a non-gating perf smoke.
- Never use `integration/default.rules` (stale output from an older generator).
- Ported tests live in `test/backwards-compatibility/` with a `README.md` recording upstream commit `ac14c5f…`, MIT attribution, and a ported/skipped/replaced table.

### 7.4 Ported / skipped / replaced

| Upstream suite      | ~its | Disposition                                                                                                                                          |
| ------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ParserSpec`        | 26   | **Skipped.** Tests the Haskell combinator library, which does not exist. Replaced by `test/unit/` tests for the cursor, expected sets, and recovery. |
| `ExprParserSpec`    | 53   | **Ported** round-trip strings. Error-position assertions **replaced** by diagnostics tests.                                                          |
| `RuleParserSpec`    | 58   | **Ported** AST-equality tests, translated to new node shapes. Error assertions **replaced** by diagnostics tests.                                    |
| `RuleGeneratorSpec` | 27   | **Ported** exact-output goldens, including `indent.ward`/`indent.rules` and the smoke compile.                                                       |
| `TSGeneratorSpec`   | 8    | **Ported** exact-output goldens, including `integration/wards/*.ts`.                                                                                 |
| `LocSpec`           | 6    | **Skipped.** Tests dead location-diffing code.                                                                                                       |
| `LogicPrinterSpec`  | 2    | **Skipped.** Tests an unused pretty-printer.                                                                                                         |
| `RuleLangSpec`      | 1    | **Skipped.** Tests an internal CodePrinter that the rewrite does not have.                                                                           |
| `OptionParserSpec`  | 1    | **Skipped.** Placeholder; CLI behaviour is covered by `test/unit/cli-args.spec.ts`.                                                                  |
| `integration/` e2e  | ~64  | **Adopted** with refreshed deps and a patched harness.                                                                                               |

Every skip is justified by dead code, a different architecture, or a replaced assertion. No skipped test hides a behavioural difference; if it did, it would need a ledger entry.

### 7.5 Fixtures and provenance

```
test/
├── unit/                     # the rewrite's own tests
├── backwards-compatibility/
│   ├── README.md             # upstream commit, MIT attribution, ported/skipped/replaced table
│   ├── fixtures/
│   │   ├── upstream/         # 9 examples/*.ward (including smoke-test.ward), plus indent.rules
│   │   └── …                 # any additional golden inputs
│   ├── expr-parser.spec.ts
│   ├── rule-parser.spec.ts
│   ├── rule-generator.spec.ts
│   ├── ts-generator.spec.ts
│   └── smoke.spec.ts
└── e2e/
    ├── README.md
    ├── firebase.json
    ├── wards/                # 9 .ward + 9 .ts (generated TS goldens)
    ├── test/                 # 9 behavioural specs
    ├── util/rules.ts         # compiles .ward via the public API
    └── vitest.config.ts
```

- The 18 upstream `.ward` files are `examples/*.ward` (9) plus `integration/wards/*.ward` (9). The 9 examples live in `test/backwards-compatibility/fixtures/upstream/`; the 9 integration wards live in `test/e2e/wards/` and are also read by the backwards compatibility suite. Copy them with provenance; do not edit them.
- `test/e2e/wards/*.ts` are both the e2e imports and the TS golden snapshots. `test/backwards-compatibility/ts-generator.spec.ts` reads them.
- `test/backwards-compatibility/fixtures/upstream/indent.rules` is the upstream golden rules fixture.
- `test/backwards-compatibility/fixtures/upstream/smoke-test.ward` is the 74 KB corpus.
- `test/backwards-compatibility/README.md` records the upstream commit, the MIT notice, and the table above.
- `test/e2e/README.md` records how the suite was adapted (deps refreshed, `execPath` replaced by the public API, Mocha→vitest).

### 7.6 Normative order

1. This spec and `docs/deviations.md`.
2. Ported golden tests in `test/backwards-compatibility/`.
3. Upstream source at `ac14c5f…` for generator behaviour not spelled out here.
4. The upstream analysis (explanatory only).

### 7.7 E2E suite

- Nine specs, ~64 its: `arraysAndTuples`, `const`, `expressions`, `logic`, `optionalTypes`, `paths`, `primitiveTypes`, `simple`, `validations`.
- Behavioural assertions only: `assertSucceeds`/`assertFails` against the Firestore emulator.
- Refreshed dependencies: current `@firebase/rules-unit-testing`, `firebase`, `firebase-tools`, `vitest`, `typescript`; pin in `pnpm-lock.yaml`.
- `test/e2e/util/rules.ts` calls the public `compile` API, not a spawned binary. CLI behaviour is covered separately.
- The generated TS types compile-check the test payloads.
- Run via `pnpm exec firebase emulators:exec --only firestore "vitest run --config test/e2e/vitest.config.ts"`.
- Any e2e skip or assertion change needs a ledger entry; the default is to keep the upstream semantics.
- `arraysAndTuples.ward` is compiled from a derived source because FW203 rejects its four typed `allow read, write` directives. The vendored fixture stays byte-for-byte; D25 records the adaptation.

### 7.8 Smoke corpus

`smoke-test.ward` must compile to rules and TS with zero diagnostics. A `pnpm bench:smoke` script reports parse/compile time; CI only asserts compilation, not a timing threshold. The upstream reference is ~1–2 ms parse time; the rewrite should stay in the same order of magnitude.

---

## 8. Deviation ledger

The canonical ledger is [docs/deviations.md](./deviations.md). Summary:

| ID  | Area         | Original                                      | Rewrite                                                |
| --- | ------------ | --------------------------------------------- | ------------------------------------------------------ |
| D01 | CLI          | Compile errors exit 0                         | Exit 1                                                 |
| D02 | CLI          | Unknown flags silently ignored                | Exit 2                                                 |
| D03 | CLI          | Help to stderr                                | Help to stdout                                         |
| D04 | CLI          | Positional args ignored                       | Exit 2                                                 |
| D05 | CLI          | `-i` + `-s` last-wins                         | Exit 2                                                 |
| D06 | CLI          | Unknown language exits 0                      | Exit 2                                                 |
| D07 | CLI          | TTY stdin blocks                              | Exit 2                                                 |
| D08 | CLI          | `-` is a filename                             | `-` is stdin/stdout                                    |
| D09 | CLI          | Internal failures crash/exit 0                | `FW900`, exit 70                                       |
| D10 | CLI          | IO exceptions uncaught                        | Clean error, exit 2                                    |
| D11 | Diagnostics  | One error, wrong positions, no expected/found | Structured, absolute spans, multi-error, frames        |
| D12 | Diagnostics  | No codes                                      | Stable `FW` codes                                      |
| D13 | Diagnostics  | Unused warning machinery                      | `T[n]`/`const` warnings, exit 0                        |
| D14 | Semantics    | Read+write typed path emits broken rules      | `FW203` error, typed paths only                        |
| D15 | Semantics    | Unknown type emits undefined function         | `FW204` error                                          |
| D16 | Semantics    | Duplicate type emits duplicate functions      | `FW205` error                                          |
| D17 | Semantics    | Invalid `let` name can emit invalid rules     | `FW208` error                                          |
| D18 | Numerics     | 32-bit `Float`, `Int` rounded through `Float` | JS doubles, safe integers, `FW209`                     |
| D19 | Distribution | npm `fireward` + native binaries + Docker     | npm `fireward.ts`, Node ≥22, no native binaries/Docker |
| D20 | Versioning   | `2.0.19`                                      | `0.x` → `1.0.0` = semantic parity                      |
| D21 | API          | No library API                                | `parse`/`compile`                                      |
| D22 | Migration    | None                                          | Docs guide; no codemod                                 |
| D23 | CLI          | `-V` prints `2.0.19`                          | Prints `fireward.ts` version                           |
| D24 | CLI          | Upstream `usageInfo` text                     | New help text                                          |
| D25 | E2E harness  | Typed `allow read, write` fixture compiles    | Derived source splits the directive; fixture untouched |
| D26 | Generator    | Grouped type check omits its closing `)`      | Closing `)` emitted                                    |
| D27 | Generator    | `null` check has a trailing space             | Trailing space removed                                 |

Preserved on purpose (not deviations): `rules_version` always `'2'`; option vars verbatim; `is____X`; `is______PathType` (six underscores); wrapper; TS preamble; spacing; blank lines; no trailing newline; comments discarded; duplicate fields unchecked; primitive-shadowing aliases unchecked; recursive aliases allowed; unknown option vars verbatim; one-expression function bodies; no block comments/exponent literals/chained indexing/single-quoted map keys; no config files/watch mode/multiple outputs.

Not ported (no observable difference): dead Haskell modules (`RulePrinter`, `LogicPrinter`, `Loc`, `Error`), combinator internals, the stale `integration/default.rules`.

Deferred (future surface, not deviations): `--json`, `--deny-warnings`, `--max-errors`, `--context`, `--color`, `--format=compact`; LSP/highlighting; new Firebase features; upstream roadmap items; alternative generators; docs site; Docker image; codemod.

---

## 9. Test-first implementation plan

Build in vertical slices. Each slice is test-first: write or port the failing tests, implement, go green, commit. The spec is committed before slice 1 starts.

### Slice 1 — Walking skeleton

**Goal:** the package and CLI exist and compile an empty file.

- Package metadata: `bin`, `exports`, `engines`, `files`, `packageManager`, `publishConfig`.
- `tsdown` entries for `src/index.ts` and `src/cli/main.ts`; vitest projects for unit/backwards-compatibility.
- `source.ts`, `diagnostics.ts` (types + registry skeleton), `ast.ts` (`File` + `ErrorNode`), `parser/index.ts` (returns empty `File`), `compile.ts` (parse→validate→generate; rules wrapper only), `cli/args.ts`, `cli/main.ts`, `cli/render.ts` (minimal).
- Tests: CLI reads stdin/`-i`/`-s`, writes stdout/`-o`, exit codes, help/version, empty file → wrapper; `parse`/`compile` API shape.

**Exit:** `fireward -i empty.ward` prints the wrapper; `fireward --help` works; tests green.

### Slice 2 — Expressions

**Goal:** the expression grammar, canonical printer, and numeric model.

- `parser/cursor.ts`, `parser/expressions.ts`, `printer.ts`.
- Port `ExprParserSpec` round-trip strings; add diagnostics tests for expression errors; numeric fixture table.
- Test `FW100`, `FW201`, and expression recovery.

**Exit:** all expression round-trip goldens pass; expression diagnostics have spans, expected sets, and found tokens; numeric fixtures pass.

### Slice 3 — Types, paths, functions, options

**Goal:** the full file grammar and recovery.

- `parser/types.ts`, `parser/rules.ts`, `parser/recovery.ts`.
- Port `RuleParserSpec` AST tests (translated); add recovery tests for multiple errors.
- Test path parts, inline types, tuples, validations, functions, option vars.

**Exit:** all grammar fixtures parse; AST matches translated expectations; recovery produces holes and multiple diagnostics.

### Slice 4 — Validation

**Goal:** the complete semantic layer.

- `validate.ts`: `number`, unknown/duplicate types, field names, `let` names, read+write typed path, warnings `T[n]`/`const`, safe integers.
- Complete the diagnostic registry and message table.

**Exit:** every code has a unit test; warnings exit 0; errors exit 1; no output on errors.

### Slice 5 — Rules generator

**Goal:** rules output matches the goldens and the e2e rules behaviour.

- `generate/rules.ts`: wrapper, type functions, path augmentation, functions, allow, option vars; exact quirks.
- Port `RuleGeneratorSpec` goldens; `indent.rules`; `smoke-test.ward`.
- Adopt the e2e suite's rules behaviour using the committed upstream `wards/*.ts` snapshots until slice 6.

**Exit:** rules goldens green; smoke corpus compiles; e2e rules behaviour green.

### Slice 6 — TS generator

**Goal:** TS output matches the goldens and the e2e type-check.

- `generate/typescript.ts`: preamble, type aliases, mappings.
- Port `TSGeneratorSpec`; regenerate `test/e2e/wards/*.ts` and compare to the committed goldens; e2e type-check.

**Exit:** TS goldens green; e2e green with generated TS.

### Slice 7 — CLI hardening and rendering

**Goal:** the full CLI contract and diagnostic experience.

- Full `render.ts` (frames, colour, truncation, multi-line, Unicode width), `args.ts` (all flags and errors), atomic writes, IO errors, help/version, `-i -`/`-o -`, TTY check, exit codes.
- Golden stderr fixtures from the diagnostics prototype; CLI contract tests; `NO_COLOR`.

**Exit:** rendering matches the eight prototype cases; CLI contract tests green; `-o` untouched on errors.

### Slice 8 — Docs, backwards compatibility audit, release

**Goal:** the public package is ready.

- `README.md`, `docs/language.md`, `docs/migration.md`, `docs/deviations.md` final, `LICENSE`, `test/backwards-compatibility/README.md`, `test/e2e/README.md`.
- Full backwards compatibility audit: every upstream test accounted for; e2e green; smoke corpus; `pnpm pack --dry-run`.
- CI workflows; release dry-run; `1.0.0-beta.1`.

**Exit:** all backwards compatibility tests green on Node 22 and 24; docs complete; package publishable.

### Definition of done

- All backwards compatibility tests ported/skipped/replaced per §7.4; the README table is complete.
- All e2e specs green on Node 22 and 24.
- `smoke-test.ward` compiles to rules and TS without errors.
- CLI contract tests green; diagnostic rendering matches the prototype's eight cases.
- Docs complete; the migration guide covers every deviation.
- CI green on 22/24; release dry-run succeeds.
- `1.0.0-beta.1` published (or ready to publish).

### Commit discipline

- One slice per commit series; each slice ends green.
- Ported tests land with the implementation they test, not in a separate "test later" commit.
- No skipped test without a ledger/README entry.
- No generated-output change without a golden update and a ledger entry if it is a deviation.

---

## 10. CI and release

### 10.1 CI

`.github/workflows/ci.yml` runs on every push and pull request. Both jobs run on **Node 22 and Node 24** (matrix), Ubuntu only.

**`check` job**

1. Checkout.
2. `pnpm/action-setup` with `version: 12.15.0`.
3. `actions/setup-node` with the matrix Node version and pnpm cache.
4. `pnpm install --frozen-lockfile`.
5. `pnpm test:format`.
6. `pnpm test:lint`.
7. `pnpm test:types`.
8. `pnpm test:unit`.
9. `pnpm test:backwards-compatibility`.
10. `pnpm build`.
11. Smoke: `node dist/cli.js -i test/backwards-compatibility/fixtures/upstream/smoke-test.ward > /dev/null`.
12. `pnpm pack --dry-run`.

**`e2e` job**

1. Checkout.
2. `pnpm/action-setup`.
3. `actions/setup-node` with the matrix Node version and pnpm cache.
4. `actions/setup-java` with Temurin 21.
5. `pnpm install --frozen-lockfile`.
6. `pnpm build`.
7. Cache `~/.cache/firebase/emulators` keyed by `pnpm-lock.yaml`.
8. `pnpm test:e2e` (runs `firebase emulators:exec`).

Use `concurrency` with `cancel-in-progress: true`. Permissions: `contents: read`.

**Formatting scope:** `oxfmt` ignores `.agents/` (vendored skill docs) and `docs/research/` (reference material whose tables contain code spans with `|`). `pnpm format` covers `src/`, `test/`, `docs/adr/`, `docs/spec.md`, `docs/deviations.md`, and root config/docs. Run it once in slice 1 so `test:format` is green before CI is enabled.

### 10.2 Release

`.github/workflows/release.yml` runs on `v*` tags.

1. Verify the tag matches `package.json`'s version.
2. Run the same checks (or depend on a successful CI run).
3. `pnpm build`.
4. `npm publish --provenance --access public` (with `NPM_TOKEN`; `id-token: write` for provenance).
5. `gh release create "$TAG" --generate-notes`.

Pre-release versions (`1.0.0-beta.x`) publish with `--tag beta`; stable versions with `latest`.

### 10.3 Local commands

```
pnpm install
pnpm test:unit
pnpm test:backwards-compatibility
pnpm test:e2e
pnpm test            # format + lint + types + unit + backwards compatibility
pnpm build
pnpm bench:smoke
```

`pnpm test` does not run e2e (it needs the emulator); CI runs both.

---

## 11. Documentation and migration

### 11.1 Deliverables

- `README.md`: what it is, status, install (`npm install -g fireward.ts`, `npx fireward.ts`), quick start, CLI table, links to the language reference, migration guide, deviations, and spec, licence/attribution.
- `docs/language.md`: the full `.ward` language reference, adapted from upstream's readme with MIT attribution. Covers types, paths, functions, expressions, validations, option vars, comments, the numeric model, and diagnostics. Links to the deviations for differences.
- `docs/migration.md`: migrating from `fireward` 2.0.19.
- `docs/deviations.md`: the canonical ledger.
- `docs/spec.md`: this spec.
- `docs/adr/0001`–`0005`.
- `test/backwards-compatibility/README.md`, `test/e2e/README.md`: provenance and adaptation notes.
- `LICENSE`: MIT with upstream attribution.

No docs site, playground, Docker image, or codemod.

### 11.2 Migration guide content

- Install `fireward.ts`; the binary is still `fireward`; the flags are the same.
- `.ward` files are source-compatible except for the new errors (read+write typed paths, unknown/duplicate types, invalid `let` names, unsafe integers).
- CLI behaviour changes: compile errors exit 1; unknown flags/positionals/conflicting input/unknown languages exit 2; help goes to stdout; TTY stdin errors; internal errors exit 70; `-V` prints the new version; `-i -`/`-o -` work.
- Warnings: `T[n]` and `const` now warn but still compile.
- Numeric model: JS doubles and exact safe integers; high-precision float literals may print differently; integers outside the safe range are errors.
- Docker: no image in v1; use `npx fireward.ts` or a Node base image; remove the old `-c` workaround (unknown flags are now rejected).
- No codemod; the language is unchanged for valid inputs.
- Versioning: `1.0.0` means semantic parity with 2.0.19, not byte-identical output.

### 11.3 README status

Until 1.0.0, the README says the package is pre-release and links to the spec. At 1.0.0, it becomes the public entry point and the status note is removed.

---

## 12. ADRs

- [ADR-0001: Expressions are structured trees, not canonical strings](./adr/0001-expressions-are-structured-trees.md)
- [ADR-0002: Expression trees use Firestore precedence, not upstream's flat chain](./adr/0002-precedence-correct-expression-trees.md)
- [ADR-0003: Hand-written recursive descent parser](./adr/0003-hand-written-recursive-descent-parser.md)
- [ADR-0004: Structured diagnostics with stable codes](./adr/0004-structured-diagnostics-with-stable-codes.md)
- [ADR-0005: Backwards compatibility tests and deviation policy](./adr/0005-backwards-compatibility-tests-and-deviation-policy.md)

---

## Appendix A — Diagnostic code registry and message table

| Code    | Severity | Trigger                                         | Message                                                                                                                                                   | Label                                              | Help                                                                                                                                                                         |
| ------- | -------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FW100` | error    | Generic syntax error                            | `expected <X>, found <Y>` (one expected) or `unexpected <Y>` (multiple)                                                                                   | optional                                           | optional                                                                                                                                                                     |
| `FW101` | error    | Missing `:` after a field name                  | ``expected `:` after field name``                                                                                                                         | ``found `<token>` ``                               | ``field declarations look like `name: type` ``                                                                                                                               |
| `FW102` | error    | Missing `=` after a type name                   | ``expected `=` after type name``                                                                                                                          | ``found `<token>` ``                               | ``type declarations look like `type User = { ... }` ``                                                                                                                       |
| `FW201` | error    | Forbidden symbol                                | `` `<symbol>` is not allowed in .ward expressions ``                                                                                                      | ``use `==` instead`` for `===`; otherwise optional | ``Firestore rules have no strict-equality operator; `==` is the equality test`` for `===`; otherwise optional                                                                |
| `FW202` | error    | Leftover input / expected top-level declaration | `expected a top-level declaration`                                                                                                                        | ``found `<token>` ``                               | ``top-level declarations are `type`, `function`, `match`, and option variables; the `service cloud.firestore` wrapper is added automatically``                               |
| `FW203` | error    | Read+write on a typed path                      | `` `<op1>` and `<op2>` cannot share one `allow` directive on a typed path ``                                                                              | `split into separate directives`                   | ``write `allow read: ...;` and `allow write: ...;` on separate lines``; `Fireward adds the path type check to write directives; it can't run on a read (upstream issue #37)` |
| `FW204` | error    | Unknown type name                               | ``unknown type `<name>` ``                                                                                                                                | `not declared`                                     | ``declare it with `type <name> = ...` ``                                                                                                                                     |
| `FW205` | error    | Duplicate type name                             | ``type `<name>` is declared more than once``                                                                                                              | `duplicate declaration`                            | `first declared at <file>:<line>:<column>`                                                                                                                                   |
| `FW206` | error    | Banned `number` type                            | ``type `number` is not allowed``                                                                                                                          | ``use `int` or `float` ``                          | `` `number` is ambiguous; use `int` or `float` explicitly``                                                                                                                  |
| `FW207` | error    | Invalid quoted field name                       | ``field `<name>` contains an illegal character `/` `` / ``field `<name>` cannot consist entirely of periods`` / ``field `<name>` cannot match `__.*__` `` | optional                                           | optional                                                                                                                                                                     |
| `FW208` | error    | Invalid `let` name                              | `` `let` name must be an identifier``                                                                                                                     | ``found `<text>` ``                                | ``let bindings look like `let name = expression;` ``                                                                                                                         |
| `FW209` | error    | Unsafe integer literal                          | `integer literal is outside the safe integer range`                                                                                                       | ``found `<text>` ``                                | `JavaScript can represent integers exactly up to 2^53 - 1`                                                                                                                   |
| `FW301` | warning  | Legacy `T[n]`                                   | `` `<T>[<n>]` is deprecated``                                                                                                                             | ``use a tuple: `[T, T, T]` ``                      | `` `T[n]` was the old fixed-length list syntax; `T[]` is an unvalidated list, and `[T, T, T]` is a tuple``                                                                   |
| `FW302` | warning  | Legacy `const`                                  | `` `const` is deprecated``                                                                                                                                | ``use `readonly` instead``                         | `` `const` is the legacy spelling of `readonly` ``                                                                                                                           |
| `FW900` | error    | Internal compiler error                         | `internal compiler error`                                                                                                                                 | optional                                           | `this is a bug; please report it at https://github.com/matt-oakes/fireward.ts/issues`                                                                                        |

Notes:

- `FW100` uses the expected set: with one alternative the message is `expected X, found Y`; with multiple, the message is `unexpected Y` and the renderer adds `= expected: …`.
- `FW201` is one code for all forbidden symbols; the symbol is named in the message and the span covers the symbol.
- `FW203` names the actual operations, not always `read`/`write`.
- `FW205`'s help line uses the first declaration's location; related-information rendering is deferred with `--json`.
- `FW207` has three message variants under one code; the span covers the field name.
- `FW301`'s message uses the actual element type and size (for example `` `string[3]` is deprecated ``).
- `FW900` is rendered by the CLI when `InternalCompilerError` is caught; the library export carries the original error.

---

## Appendix B — Upstream fixture provenance

- Upstream: `bijoutrouvaille/fireward`, commit `ac14c5fa21596a10a15ede30a7b7fb737a4aee8d`, npm `fireward` 2.0.19, MIT © 2017–2020 Bijou Trouvaille.
- The 18 `.ward` fixtures are `examples/*.ward` (9) and `integration/wards/*.ward` (9).
- `test/fixtures/indent.ward` / `indent.rules` are upstream's golden pair.
- `integration/wards/*.ts` are upstream's generated TS snapshots; they become `test/e2e/wards/*.ts`.
- `integration/default.rules` is stale output from an older generator; do not use it.
- The upstream analysis's "seven underscores" for `is______PathType` is a miscount: the actual fixture and generator produce **six** (`is____` + `__PathType`). The spec and tests pin six.
- Ported tests are rewritten in vitest; the Haskell source is not vendored. The MIT notice and provenance live in `test/backwards-compatibility/README.md`.

---

## Appendix C — Open questions

None. The map is complete when this spec is committed. If implementation finds a contradiction, reopen the map rather than deciding silently.
