# Fireward.ts

A TypeScript reimplementation of Fireward, the abandoned Haskell compiler that turns `.ward` files into Firestore security rules and matching TypeScript types. Exists to make the compiler maintainable, diagnosable, and extensible.

## Language

**.ward file**:
The source file the compiler consumes: one file describes a Firestore database's schema and access rules.
_Avoid_: ward script, rules file, schema file

**ward language**:
The typed schema-and-permissions language `.ward` files are written in: type definitions, match paths, functions, and allow conditions.
_Avoid_: fireward syntax, rules language

**rules**:
The generated Firestore security rules text a `.ward` file compiles to.
_Avoid_: firestore.rules (when naming the generated output), security rules

**types**:
The generated TypeScript declarations matching the rules' schema.
_Avoid_: typings, typings file

## Compatibility

**Backwards compatibility bar**:
The standard the rewrite's output must meet: semantic compatibility — same input produces functionally equivalent rules and types; cosmetic output differences are allowed.
_Avoid_: compat bar, byte-identical output

**Backwards compatibility tests**:
The original Fireward's test suites, ported, that judge whether the rewrite meets the backwards compatibility bar: the golden unit tests and the behavioral e2e suite.
_Avoid_: parity oracle, the test suite (ambiguous — the rewrite will have its own tests too)

**Deviation policy**:
The rule for where the rewrite may differ from the original: CLI footguns and known bugs are fixed loudly; generated-output quirks are preserved.
_Avoid_: quirk policy, compat exceptions

**Deviation ledger**:
The spec's documented list of every intentional difference between the original and the rewrite.
_Avoid_: changelog (that's for releases)

**Canonical expression form**:
The normalized rules-language text an expression prints to, matching original Fireward's spacing, quoting, and literal formatting.
_Avoid_: pretty-printed expression, formatted expression

**Full diagnostics**:
The rewrite's error-handling standard: line/column positions, expected/found messages, and recovery so one run reports multiple errors.
_Avoid_: better error handling (fuzzy)

## Diagnostics

**Diagnostic**:
A structured report of a problem in a .ward file, carrying a severity, a stable code, a source span, and a message.
_Avoid_: error message, warning message (when naming the structured value)

**Warning tier**:
Non-fatal diagnostics that still write the generated rules and types and exit 0.
_Avoid_: soft errors

**Diagnostic code**:
The stable `FW`-prefixed identifier for a diagnostic kind.
_Avoid_: error number
