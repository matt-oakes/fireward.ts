# Structured diagnostics with stable codes

## Context

Original Fireward reports one error per file, often at the wrong position, with no source excerpt, no caret, and no expected/found. Its two catch-all messages are `Could not parse on\n  on line N, column M` and `Unexpected parser error.` with no location. The rewrite's stated pain is exactly this. The diagnostics design was prototyped as three renderings (rustc-style frames, compact list, narrative) against eight real failure cases.

## Decision

Diagnostics are structured values: stable `FW` code, severity, absolute span, message, optional label, context, expected set, found token, and help lines. The default human rendering is rustc-style frames (variant A) with source excerpts, carets, and `= note:`/`= expected:`/`= help:` lines. There is a first-class warning tier (`T[n]`, `const`), and no output is written when there are errors. The read+write-on-a-typed-path bug becomes `FW203`, narrowed to typed paths and read-ish/write-ish mixes.

## Considered options

- **Variant A — rustc-style frames:** most information-dense and familiar; carries the full-diagnostics standard. Chosen.
- **Variant B — compact list:** loses help/context; documented as a future `--format=compact`.
- **Variant C — narrative:** needs hand-written prose per diagnostic and wraps code spans awkwardly; dropped.
- **JSON-first:** useful for tooling, but not the default human experience; deferred as `--json`.
- **Library-default messages:** rejected because no candidate library offers the required recovery and expected/found, and the message wording is part of the product.

## Consequences

- `FW` codes and message wording become public API; new codes are additive, changing a code's meaning is major.
- The core returns structured diagnostics; the CLI renderer is a pure view. This is the seam a future LSP and `--json` consume.
- The warning tier makes `T[n]` and `const` non-fatal but visible; `--deny-warnings` is future surface.
- The read+write error is deliberately narrower than the original maintainer's stated plan so untyped `allow read, write` in the 74 KB corpus keeps compiling.
- Error-position assertions in the upstream suites are replaced, not ported: they encode the bug.
