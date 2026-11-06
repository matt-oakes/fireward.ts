# Backwards compatibility tests and deviation policy

## Context

The original Fireward is dormant and distributed as native binaries; the rewrite is a pure-TypeScript successor. The compatibility question is not whether output is byte-identical but whether the same `.ward` input produces functionally equivalent rules and types. The original's suites are the best available baseline: ~180 golden unit tests, a TypeScript e2e suite against the Firestore emulator, and a 74 KB real-world corpus.

## Decision

The backwards compatibility bar is semantic compatibility, not byte-identical output. The backwards compatibility tests are the original's suites, ported: golden unit tests translated to vitest, the e2e suite adopted with refreshed dependencies, and `smoke-test.ward` as a large-file fixture. Ported tests preserve their **semantics**; error-position assertions are replaced by diagnostics tests because they encode the bug being fixed. Generated-output quirks are preserved. CLI footguns and known bugs are fixed loudly. Every deliberate difference is recorded in `docs/deviations.md`. Upstream source at commit `ac14c5f…` is the normative fallback for generator behaviour the spec does not spell out.

## Considered options

- **Byte-identical output:** would forbid the precedence-correct AST, the numeric-model fix, and any diagnostic improvement; also brittle against Haskell formatting. Rejected.
- **Rewrite the tests from scratch:** loses the strongest evidence of compatibility and invites drift. Rejected.
- **Differential testing against the original binary:** useful as a one-off check, but the Haskell toolchain is dormant and awkward to run in CI; the ported suites are the durable compatibility check. Rejected as the primary strategy.
- **Semantic compatibility + ported suites + deviation ledger:** chosen.

## Consequences

- The ported goldens pin exact output for the quirks we keep; the e2e suite pins behaviour for the semantics we preserve.
- Skipped tests must be justified by dead code, a different architecture, or a replaced assertion; no skip may hide a behavioural difference.
- The deviation ledger is part of the spec, not an afterthought; a change without a ledger entry is a bug.
- The rewrite does not need the Haskell toolchain to prove compatibility, which keeps CI fast and portable.
- The numeric-model change (D18) is the one place a literal's value can differ from upstream; it is documented and accepted as minor.
