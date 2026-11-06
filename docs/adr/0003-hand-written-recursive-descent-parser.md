# Hand-written recursive descent parser

## Context

The `.ward` grammar is char-level: spaced floats (`3 . 14`), path literals with `$(…)` interpolation whose `/` is context-dependent, dotted chains, quoted Unicode field names, and `:`/`-` inside path segments. The rewrite's defining feature is full diagnostics — exact positions, expected/found, and multiple errors from one run — and the grammar is frozen at upstream v2.0.19, pinned by the ported backwards compatibility tests. A parser survey and two head-to-head spikes (hand-written vs Chevrotain) were run before this decision.

## Decision

Fireward.ts uses a hand-written recursive descent parser with a designed diagnostics core: absolute spans, furthest-failure expected sets, sync-point recovery, and hole nodes. The parser sits behind a pure `parse(source) → { ast, diagnostics }` seam. Chevrotain remains the documented library fallback; Lezer is reserved for a possible future editor/highlighting grammar.

## Considered options

- **Chevrotain 13:** the only maintained library offering recovery and expected/found. The spike needed manual recovery in three places anyway, plus a `Word` category for contextual keywords, path-char adjacency checks, a `**` gate, and still could not express `3 . 14`. Adds six packages and a second grammar model.
- **Lezer:** incremental and editor-grade, but its author states detailed error messages are out of scope. Wrong tool for the diagnostics goal; right tool for a future editor grammar.
- **Peggy, nearley, tree-sitter, parser combinators:** fail at least one of multi-error recovery, expected/found, or exact positions by design; tree-sitter's expected-token messages have been an open request since 2019.
- **Hand-written recursive descent:** owns the diagnostics core end to end, treats char-level quirks as ordinary branches, has zero runtime dependencies, and is fast (~1.4 ms on the 74 KB corpus vs ~7.2 ms cold for Chevrotain).

## Consequences

- We own the parser and its tests: roughly 1.5–2.5k LoC for the full grammar plus the diagnostics core.
- No incremental parsing. Irrelevant at `.ward` file sizes; a future editor grammar is Lezer's job.
- Recovery sync points are hand-designed (top-level starts, `;`, `}`, `,`, `)`, `]`) and need their own tests.
- The usual hand-written risk — grammar churn — does not apply: the grammar is frozen and the backwards compatibility tests pin it.
- The diagnostics core is the part that must be designed properly, not accreted; ADR-0004 records its shape.
