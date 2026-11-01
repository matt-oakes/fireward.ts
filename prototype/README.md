# Parser spikes — PROTOTYPE, throwaway

Answer one question for [ticket #3 — Choose the parser technology](https://github.com/matt-oakes/fireward.ts/issues/3): **which parser technology should Fireward.ts commit to?**

Two spikes, same fixtures, same cases:

- `parser-spike.mjs` — hand-written recursive descent with a diagnostics core (zero dependencies).
- `chevrotain-spike.mjs` — Chevrotain 13 (the library fallback from the survey).

Side-by-side findings: [`COMPARISON.md`](./COMPARISON.md).

Not production code. Do not merge to `main`. The validated decision (and only that) belongs in the spec.

## Run them

```sh
node prototype/parser-spike.mjs            # named cases + whole corpus
node prototype/parser-spike.mjs --bench    # + 20-run timing on the 74 KB corpus
node prototype/parser-spike.mjs --file x.ward
node prototype/parser-spike.mjs --file x.ward --semantic   # include semantic checks
node prototype/parser-spike.mjs --json --file x.ward

node prototype/chevrotain-spike.mjs        # same cases, Chevrotain
node prototype/chevrotain-spike.mjs --bench
node prototype/chevrotain-spike.mjs --file x.ward
node prototype/chevrotain-spike.mjs --file x.ward --semantic
```

The hand-written spike has no dependencies and no build step. The Chevrotain spike needs `pnpm install` (chevrotain is a devDependency on this branch). Node 24 runs both `.mjs` files directly.

## What it demonstrates

- **Coverage.** Parses every `.ward` file from upstream Fireward (`fixtures/examples/` and `fixtures/integration/`): 18/18 clean.
- **Full diagnostics.** `fixtures/broken.ward` produces five diagnostics in one run — missing `:`, banned `number` type, a stray `=` in a function body, a read+write directive (upstream bug #37, now a compile error), and the forbidden `===` symbol — each with line/column, a source excerpt, and a caret.
- **Expected/found.** `fixtures/wrapper.ward` (a hand-written `service cloud.firestore` wrapper) reports the expected top-level declaration set and the found token, instead of upstream's `Could not parse on\n on line N`.
- **Recovery.** Errors in an inline type, a function body, and a match body do not stop the run; the parser syncs at `.ward`-shaped boundaries and keeps going.
- **Char-level quirks.** `fixtures/quirks.ward` covers `3 . 14`, `- 3.5`, quoted Unicode field names, `readonly`/`const`, tuples with optional items, literal unions, path literals with `$(...)`, ternaries, indexing, and map literals.
- **Speed.** 74 KB `smoke-test.ward`: ~1–2 ms per parse after warmup.

## Deliberate spike shortcuts

- The AST is minimal and only used to prove spans + parse success; no generator, no printer.
- Recovery is coarse: sync to `;`/`}`/next top-level keyword. Ticket #4 owns the real recovery design.
- Semantic checks are illustrative (gated behind `--semantic`), not the deviation ledger.
- Error codes are ad hoc; ticket #4 owns the final set.
- Only the grammar surface exercised by the corpus is implemented; parity edge cases are for the real parser.

## Files

- `parser-spike.mjs` — the hand-written parser, diagnostics core, renderer, and CLI.
- `chevrotain-spike.mjs` — the Chevrotain lexer/parser, diagnostics adapter, and CLI.
- `COMPARISON.md` — the side-by-side findings and recommendation.
- `fixtures/` — upstream examples and integration wards (MIT, © Bijou Trouvaille), plus the broken/wrapper/quirks cases written for this spike.
