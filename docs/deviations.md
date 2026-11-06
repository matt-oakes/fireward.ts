# Deviation ledger

Every intentional difference between original Fireward (`fireward` 2.0.19, upstream commit `ac14c5fa21596a10a15ede30a7b7fb737a4aee8d`) and Fireward.ts is recorded here. The policy is: **CLI footguns and known bugs are fixed loudly; generated-output quirks are preserved.** If a change is not in this ledger, it is not intentional.

The ledger is normative alongside [the implementation spec](./spec.md). Each entry records the original behaviour, the rewrite's behaviour, why, and the tests or fixtures that pin it. This is the final ledger for the 1.0.0 compatibility promise.

## Summary

| ID  | Area         | Original                                      | Rewrite                                                |
| --- | ------------ | --------------------------------------------- | ------------------------------------------------------ |
| D01 | CLI          | Compile errors exit 0                         | Exit 1                                                 |
| D02 | CLI          | Unknown flags silently ignored                | Exit 2                                                 |
| D03 | CLI          | Help to stderr                                | Help to stdout                                         |
| D04 | CLI          | Positional arguments ignored                  | Exit 2                                                 |
| D05 | CLI          | `-i` + `-s` last-wins                         | Exit 2                                                 |
| D06 | CLI          | Unknown language exits 0                      | Exit 2                                                 |
| D07 | CLI          | TTY stdin blocks                              | Exit 2                                                 |
| D08 | CLI          | `-` is a filename                             | `-` is stdin/stdout                                    |
| D09 | CLI          | Internal failures crash/exit 0                | `FW900`, exit 70                                       |
| D10 | CLI          | IO exceptions uncaught                        | Clean error, exit 2                                    |
| D11 | Diagnostics  | One error, wrong positions, no expected/found | Structured, absolute spans, multi-error, frames        |
| D12 | Diagnostics  | No diagnostic codes                           | Stable `FW` codes                                      |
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

---

## CLI

### D01 — Compile errors exit non-zero

- **Original:** `Main.hs` prints the error to stderr and exits 0. A broken `.ward` file looks like success to a build pipeline.
- **Rewrite:** Any error diagnostic exits **1**, stdout is empty, and `-o` is untouched.
- **Why:** The original's most damaging footgun. CI must fail when compilation fails.
- **Affected tests:** `test/unit/cli-exit-codes.spec.ts`, `test/unit/cli-io.spec.ts`.

### D02 — Unknown flags are rejected

- **Original:** `getOpt` errors are computed but discarded by `Main.hs`; unknown flags are silently ignored. The README's Docker example relies on this (`-c` is swallowed).
- **Rewrite:** Unknown flags print a usage error to stderr and exit **2**.
- **Why:** A typo must not silently compile the wrong thing.
- **Affected tests:** `test/unit/cli-args.spec.ts`.

### D03 — Help goes to stdout

- **Original:** `-h` prints `usageInfo` to **stderr**.
- **Rewrite:** `-h` prints help to **stdout** and exits 0.
- **Why:** Help is requested output, not an error; it should be pipeable.
- **Affected tests:** `test/unit/cli-help.spec.ts`.

### D04 — Positional arguments are rejected

- **Original:** `getOpt` returns `nonOptions`; `Main.hs` ignores them.
- **Rewrite:** Any positional argument prints a usage error and exits **2**.
- **Why:** A stray argument is a mistake, not something to ignore.
- **Affected tests:** `test/unit/cli-args.spec.ts`.

### D05 — `-i` and `-s` are mutually exclusive

- **Original:** Options are folded in order; the last of `-i`/`-s` wins.
- **Rewrite:** Supplying both is a usage error, exit **2**.
- **Why:** Two inputs is ambiguous; silently picking one hides the mistake.
- **Affected tests:** `test/unit/cli-args.spec.ts`.

### D06 — Unknown languages are usage errors

- **Original:** Prints `Specified language "x"not recognized.` to stderr and exits 0.
- **Rewrite:** Prints ``error: unknown language `x`; expected `rules`, `typescript`, or `ts` `` and exits **2**.
- **Why:** Fail loudly; the original message also had a missing space and a zero exit.
- **Affected tests:** `test/unit/cli-args.spec.ts`.

### D07 — TTY stdin is an error

- **Original:** With no `-i`/`-s`, reads stdin; on a terminal it blocks until EOF.
- **Rewrite:** If stdin is a TTY and no input flag is given, print a usage error and exit **2**.
- **Why:** A CLI that appears to hang is a bad first experience; piping or `-i` is explicit.
- **Affected tests:** `test/unit/cli-io.spec.ts` (TTY simulation).

### D08 — `-` means stdin/stdout

- **Original:** `-i -` tries to read a file named `-`; `-o -` writes a file named `-`.
- **Rewrite:** `-i -` reads stdin; `-o -` writes stdout. A literal file named `-` is not addressable in v1.
- **Why:** Standard CLI convention; makes pipelines explicit.
- **Affected tests:** `test/unit/cli-io.spec.ts`.

### D09 — Internal errors exit 70

- **Original:** No internal-error concept; unexpected failures surface as Haskell exceptions or generic messages, often with exit 0.
- **Rewrite:** `InternalCompilerError` is caught by the CLI, rendered as `FW900` with a "this is a bug; please report it" help line, and exits **70**.
- **Why:** Distinguish "your `.ward` is broken" (1) from "the compiler is broken" (70) in CI. This supersedes the earlier decision to use exit 2 for `FW9xx`; the message contract is unchanged.
- **Affected tests:** `test/unit/cli-internal-error.spec.ts`, `test/unit/render.spec.ts`.

### D10 — IO errors are reported cleanly

- **Original:** `readFile`/`writeFile` exceptions escape; the user sees a Haskell callstack.
- **Rewrite:** Catch read/write failures, print ``error: could not read `path`: <reason>`` or ``error: could not write `path`: <reason>``, and exit **2**.
- **Why:** Actionable errors, no callstack.
- **Affected tests:** `test/unit/cli-io.spec.ts`.

### D23 — `-V` prints the new package version

- **Original:** Prints `2.0.19` from Cabal's `Paths_fireward`.
- **Rewrite:** Prints the `fireward.ts` package version (for example `1.0.0`).
- **Why:** It is a different package with its own release line.
- **Affected tests:** `test/unit/cli-help.spec.ts`, `test/unit/package.spec.ts` (version sync with `package.json`).

### D24 — New help text

- **Original:** `usageInfo` output, including the original flag descriptions.
- **Rewrite:** A new help text with usage, flags, exit codes, and examples.
- **Why:** The old text omits exit codes and the fixed behaviours; the new text is part of the CLI contract.
- **Affected tests:** `test/unit/cli-help.spec.ts`.

---

## Diagnostics

### D11 — Structured, multi-error diagnostics

- **Original:** One error per file, ever. Positions are additive deltas and are frequently wrong (`failWith` always reports `(0,0)`). No source excerpt, no caret, no expected/found. The two catch-all messages are `Could not parse on\n  on line N, column M` (with the doubled "on") and `Unexpected parser error.` with no location.
- **Rewrite:** Structured `Diagnostic` values with absolute spans, stable codes, expected/found, source excerpts, carets, help lines, and multi-error recovery. All errors in one run, in source order, no cap. Rustc-style frames (variant A).
- **Why:** This is the pain the rewrite exists to fix.
- **Affected tests:** `test/unit/render.spec.ts`, `test/unit/parser-diagnostics.spec.ts`, `test/unit/expression-diagnostics.spec.ts`, `test/unit/recovery.spec.ts`; the eight prototype cases from the diagnostics design. Upstream `ExprParserSpec` and `RuleParserSpec` error-position assertions are **replaced**, not ported; their positions encode the bug.

### D12 — Stable `FW` codes

- **Original:** No codes; hardcoded English strings, some with typos (`Validation expressiom missing body`, `withBoilderplate`).
- **Rewrite:** Stable `FW1xx` syntax, `FW2xx` semantic, `FW3xx` warning, `FW9xx` internal codes. Codes are public API; new codes are additive, changing a code's meaning is major.
- **Why:** Machine-readable diagnostics for tooling, tests, and future LSP/`--json`.
- **Affected tests:** `test/unit/parser-diagnostics.spec.ts`, `test/unit/expression-diagnostics.spec.ts`, `test/unit/validate.spec.ts`, `test/unit/render.spec.ts`, `test/unit/cli-exit-codes.spec.ts`; the registry in `src/core/diagnostics.ts` and `docs/spec.md` Appendix A.

### D13 — Warning tier for legacy spellings

- **Original:** `Warning`/`parserWarnings` machinery exists but is never created or read. `T[n]` and `const` compile silently.
- **Rewrite:** `FW301` (`T[n]` deprecated) and `FW302` (`const` deprecated) are warnings: exit 0, output written, warnings on stderr.
- **Why:** Nudge migration without breaking existing files. `T[n]` still desugars to a tuple; `const` still means write-once.
- **Affected tests:** `test/unit/validate.spec.ts`, `test/unit/cli-exit-codes.spec.ts`, `test/unit/render.spec.ts`.

---

## Semantics

### D14 — Read+write on a typed path is an error

- **Original:** `allow read, write` on a typed path augments the directive with `is______PathType(request.resource.data, …)`, which reads `request.resource` on a read and produces `resource is undefined` at runtime (upstream issue #37). The maintainer's stated plan was to make read+write on one directive a compile error.
- **Rewrite:** `FW203` fires when a **typed** path's `allow` directive mixes read-ish (`read`, `get`, `list`) with write-ish (`write`, `create`, `update`) operations. `delete` is neither for this check. Untyped `allow read, write` remains valid.
- **Why:** Fix the bug without breaking the 74 KB corpus, which contains untyped `allow read, write` throughout. The narrowing is deliberate; the message names the actual operations.
- **Affected tests:** `test/unit/validate.spec.ts`, `test/unit/rules-generator.spec.ts`, `test/e2e/test/smoke.spec.ts` (the vendored fixture still produces four FW203 errors), `test/backwards-compatibility/fixtures/upstream/smoke-test.ward`.

### D15 — Unknown type names are errors

- **Original:** A reference to an undeclared type emits a call to an undefined `is____X` function, producing invalid rules (and an invalid TS type reference).
- **Rewrite:** `FW204` error, with a help line to declare the type.
- **Why:** The output could never work; fail at compile time.
- **Affected tests:** `test/unit/validate.spec.ts`.

### D16 — Duplicate type names are errors

- **Original:** Two `type X` declarations emit two `function is____X` definitions, producing invalid or shadowed rules.
- **Rewrite:** `FW205` error; the help line points at the first declaration.
- **Why:** The output is ambiguous and invalid.
- **Affected tests:** `test/unit/validate.spec.ts`.

### D17 — Invalid `let` names are errors

- **Original:** `_funcVarDef` parses the `let` name as an expression, so `let a.b = …` can be emitted as an invalid rules `let` line.
- **Rewrite:** `FW208` error; `let` names must be identifiers.
- **Why:** The original could generate rules that do not parse.
- **Affected tests:** `test/unit/validate.spec.ts`, `test/backwards-compatibility/rule-parser.spec.ts` (translated AST cases).

### D18 — Numeric model

- **Original:** Float literals are 32-bit Haskell `Float`; integer literals are `Int` rounded through `Float`. Printing uses Haskell `show`. Large integers lose precision silently.
- **Rewrite:** Float literals are JavaScript doubles (no float32 rounding); integer literals must be safe integers (`FW209` otherwise). Printing uses a deterministic shortest-round-trip formatter that always includes a decimal point or exponent, with Haskell-shaped `e` notation.
- **Why:** More correct numeric behaviour; the precision change is accepted as minor. The formatter keeps output stable and readable.
- **Affected tests:** `test/unit/numeric.spec.ts`, `test/unit/validate.spec.ts` (FW209), `test/backwards-compatibility/expr-parser.spec.ts` (round-trip cases), `test/backwards-compatibility/rule-generator.spec.ts`.
- **Note:** This is the one place where a literal's value can differ from upstream for high-precision input. The [migration guide](./migration.md#numeric-model) calls it out.

---

## Generator output

### D26 — Grouped type checks are closed

- **Original:** `RuleGenerator.refCheck` for `GroupedTypeRef` prints `(` and the indented union but never prints the closing `)`. `type X = (int | string)` therefore emits a `return (` expression with no matching paren, which is not valid Firestore rules.
- **Rewrite:** The closing `)` is printed on its own line, so the grouped check is balanced. The union inside the group is unchanged.
- **Why:** The upstream output cannot parse as rules. Grouping is part of the type grammar and the check must be syntactically valid; this is a generated-output bug fix, not a semantic change.
- **Affected tests:** `test/unit/rules-generator.spec.ts` ("closes a grouped type", "closes a grouped type with one member").

### D27 — `null` checks have no trailing space

- **Original:** `RuleGenerator` prints the `null` primitive check as `_addr ++ " == null "`, leaving a trailing space before the line break or the next operator.
- **Rewrite:** The check is printed as `<addr> == null` with no trailing space. Every other character of the check is unchanged.
- **Why:** The trailing space is invisible but shows up in golden diffs and makes output harder to compare; removing it does not change the rules semantics. This is a cosmetic generated-output fix.
- **Affected tests:** `test/unit/rules-generator.spec.ts` ("does not leave a trailing space after null", "primitive mappings"); `test/e2e/wards/primitiveTypes.ward` exercises a `timestamp|null` union behaviourally.

---

## E2E harness

### D25 — E2E adaptation for the `arraysAndTuples` fixture

- **Original:** `integration/wards/arraysAndTuples.ward` has four typed paths with `allow read, write: true`. Upstream's generator emits one directive with the path type check, so reads fail at runtime (upstream issue #37). Upstream's e2e suite only writes to these paths.
- **Rewrite:** The vendored fixture is untouched (byte-for-byte). `test/e2e/util/rules.ts` compiles a derived source for this one fixture, splitting each `allow read, write` into `allow read: true;` and `allow write: true;`. The write directive keeps the generated `is______PathType` check; the read directive is untyped. The suite's behavioural assertions are unchanged.
- **Why:** FW203 (D14) makes the vendored fixture uncompilable. The adaptation lets the upstream behavioural suite run without weakening the compiler or editing the fixture. Reads on these paths are not exercised by the upstream suite; the adaptation is scoped to this fixture and guarded by a replacement-count check.
- **Affected tests:** `test/e2e/test/smoke.spec.ts` (the vendored fixture still produces exactly four FW203 errors; the derived source compiles), `test/e2e/util/rules.ts`, `test/e2e/README.md`.

---

## Distribution and API

### D19 — npm package and runtime

- **Original:** npm package `fireward` (a JS shim) spawning prebuilt `fireward-osx`/`fireward-linux`/`fireward.exe` binaries; a Docker image; no library API.
- **Rewrite:** npm package `fireward.ts`, Node `>=22`, pure TypeScript/JavaScript, dual ESM/CJS library, ESM CLI, binary name `fireward`. No native binaries, no Docker image in v1.
- **Why:** Maintainability and portability; the rewrite is the successor package, not a takeover of the old name.
- **Affected tests:** `test/unit/package.spec.ts`, `test/unit/cli-*.spec.ts`; packaging is checked with `pnpm pack --dry-run`.

### D20 — Versioning

- **Original:** `fireward` 2.0.19, last published 2021.
- **Rewrite:** `0.x` during implementation; `1.0.0-beta.1` when the backwards compatibility tests are green; `1.0.0` after a soak. `1.0.0` means semantic parity with 2.0.19, not byte-identical output.
- **Why:** A new package with a deliberate compatibility promise; pre-1.0 signals the backwards compatibility tests are not yet green.
- **Affected tests:** `test/unit/package.spec.ts` (version and package metadata), `docs/spec.md` §2.4.

### D21 — Public library API

- **Original:** No library API; the CLI is the only surface.
- **Rewrite:** `parse(source) → { ast, diagnostics }` and `compile(source, { language }) → { ast, diagnostics, output? }`, plus types and `InternalCompilerError`.
- **Why:** The LSP/editor seam and testability; the CLI is a thin view over the core.
- **Affected tests:** `test/unit/api.spec.ts`, `src/index.ts`.

### D22 — Migration docs, no codemod

- **Original:** No migration story; the project is dormant.
- **Rewrite:** `docs/migration.md` covers install, same flags, behaviour changes, warnings, numeric model, Docker, and versioning. No codemod.
- **Why:** The public-successor audience needs a clear upgrade path; valid `.ward` files are source-compatible, so a codemod would add little.
- **Affected tests:** `test/unit/docs.spec.ts` (link and content checks), `docs/migration.md`.

---

## Preserved on purpose

These are **not** deviations. They are deliberate compatibility choices; do not "fix" them without a ledger entry and an ADR.

- `rules_version = '2';` is always emitted; a user-provided `rules_version` is ignored and replaced with `'2'`.
- A typed path auto-adds `allow write: if is______PathType(...);` only when its body is empty; a non-empty read-only body is left unchanged.
- Other option variables are emitted verbatim, in source order, after `rules_version`.
- Type-check functions are `is____X` (four underscores); path-check functions are `is______PathType` (six underscores). The upstream analysis's "seven" is a miscount.
- The wrapper, 2-space indentation, blank lines, `allow …: if …;` shape, and **no trailing newline** are preserved.
- The TS preamble is preserved byte-for-byte, including its comments and `WardFieldValue`/`WardTimestamp`/`WardGeoPoint` types.
- The canonical expression printer is preserved: spaces around binary operators except `.`, no space after unary operators, `{ "key": value }`, `[a, b]`, `x[4:7]`, `$(…)` interpolation.
- Comments are discarded; there is no formatter.
- Duplicate field names are not checked; upstream emits duplicate keys.
- Type aliases that shadow primitives are not checked; the alias is unreachable.
- Recursive type aliases are allowed and generate recursive checks.
- Unknown option variables are emitted verbatim.
- Literal types ignore a leading `-` (`-3` becomes `3`), and `.5` becomes `0.5`; this is upstream's raw-string normalisation.
- `read`/`get`/`list` are invalid in type validations.
- Function bodies are one expression.
- No block comments, exponent literals, `.5` expression literals, chained indexing, calls on non-name primaries, single-quoted map keys, `$` in raw map keys, `$` in path literal segments, or `\n` escapes in strings.
- No BOM stripping, no CRLF output, no Windows-specific path handling.
- No config files, watch mode, multiple outputs per invocation, Docker image, docs site, or codemod.

## Not ported

No observable difference; these are implementation/test artifacts:

- Dead Haskell modules: `RulePrinter` (`RuleGeneratorX`), `LogicPrinter`, `Loc`, `Error`.
- The Haskell parser-combinator internals and `ParserSpec`.
- The stale `integration/default.rules` golden (output from an older generator).
- The upstream `OptionParserSpec` placeholder.

## Deferred

Future surface, not deviations:

- `--json`, `--deny-warnings`, `--max-errors=N`, `--context=N`, `--color=auto|always|never`, `--format=compact`.
- LSP/syntax highlighting; a Lezer editor grammar.
- New Firebase features; generic types, file imports, type intersections.
- Alternative target generators.
- A docs site, playground, Docker image, or codemod.
