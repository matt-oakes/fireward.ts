# Expressions are structured trees, not canonical strings

## Context

Original Fireward parses an expression and immediately re-prints it to a canonical string: `FuncDef.body`, `PathDirective.condition`, and `ValidationExpr.body` are all `String`. The rewrite needs diagnostics with spans inside expressions and a compiler core a future LSP can consume.

## Decision

Expressions are structured trees whose every node carries an absolute source span. A dedicated canonical printer mirrors original Fireward's `ExprPrinter` and is the only module that knows canonical form; generators print at the edge.

## Considered options

- **Canonical strings (upstream's design):** cheapest port, but throws away positions and structure exactly where diagnostics and tooling need them.
- **Hybrid (trees during parse, strings at the AST boundary):** gets positions during parse but discards structure before consumers see it.

## Consequences

- The AST is larger than a string, and the printer owns the formatting edge cases: spaced floats, map-key quoting, `OpDot` spacing, and Haskell-compatible float formatting.
- The ported `ExprParserSpec` round-trip strings pin the printer; the `RuleParserSpec` AST equality tests need translation because the node types differ.
- Generators consume trees, so validation and future LSP features see structure rather than re-parsing text.
