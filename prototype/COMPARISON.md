# Parser spike comparison — PROTOTYPE

Both spikes answer [ticket #3](https://github.com/matt-oakes/fireward.ts/issues/3) against the same fixtures and the same cases. Throwaway code; the decision, not the code, is what survives.

| | Hand-written RD (`parser-spike.mjs`) | Chevrotain 13 (`chevrotain-spike.mjs`) |
|---|---|---|
| Corpus (`examples/` + `integration/wards/`, 18 files) | **18/18 clean** | **18/18 clean** |
| `complete.ward` | clean | clean |
| `quirks.ward` | clean | 1 diagnostic: `3 . 14` unsupported |
| `broken.ward` (5 planted errors) | **5 diagnostics, one run** | **5 diagnostics, one run** — after manual recovery |
| `wrapper.ward` (leftover input) | 1 diagnostic, 0 declarations | 2 diagnostics, 0 declarations |
| 74 KB `smoke-test.ward` | **~1.4 ms** cold | **~7.2 ms** cold / **~2.9 ms** warm |
| Whole corpus | **~3.7 ms** | **~68 ms** |
| Code | ~1,160 lines, zero deps | ~1,100 lines + chevrotain 13.2.0 |
| Dependency cost | none | 6 packages, Apache-2.0, Node ≥ 22, ESM-only |

## Diagnostics: the decisive difference

**Hand-written** gives concise, positioned messages with no per-construct tuning:

```
error[unexpected-token]: expected `:` but found `string`
  --> broken.ward:4:17
      4 |   name: { first string, last: string }
        |                 ^^^^^^
```

Recovery is three generic routines — `recoverTopLevel`, `recoverBlock`, `recoverTypeBody` — and they carried all five errors.

**Chevrotain out of the box did not recover.** Its built-in recovery resynced to the next *field start* — the same token that had just failed — made no progress, and cascaded up to `file`, which skipped the rest of the file. The first run produced four diagnostics all at line 4 and zero declarations. To reach the five errors I had to add manual sync in three places:

- `inlineTypeDef`: try/catch around the field/validation `OR`, skip to `,`/`}`.
- `file`: a recovered `topLevel` returns `undefined`; skip to the next `type`/`function`/`match`/`name =`.
- `binary`: on a forbidden symbol, skip to `;`/`}`.

That is the "per-rule taming" the survey predicted, and it is recovery code we own either way — just written against Chevrotain's state machine instead of our own cursor.

Chevrotain's default messages are also verbose:

```
error[parser]: Expecting: one of these possible Token sequences:
  1. [Readonly]
  2. [StringLiteral]
  3. [Word, Question]
  4. [Word, Colon]
  5. [Allow, Identifier]
but found: 'first'
```

A custom `IParserErrorMessageProvider` can fix that, but the token-name-to-human-label mapping is another table to maintain.

## Token-model accommodation (the char-level tax)

The `.ward` grammar is char-level. Chevrotain is lexer-first, so each quirk became a token-model decision:

- **Contextual keywords.** `get(...)`, `read`, `write`, `type`, `match`, `if`, `is`, `in` are ordinary identifiers in expressions but keywords in other positions. Reserving them in the lexer broke `get(...)` and `request.resource.data.type`. The fix was a `Word` token category covering identifiers + structural keywords, plus rewriting every identifier position to `CONSUME(Word)`.
- **Path segments.** `path-with-hyphens` and `collection:with:colon` are not single tokens. The fix was `PathChar`/`PathLitChar` categories and adjacency checks (`prev.endOffset + 1 === next.startOffset`) to reassemble them — parser code that mirrors what a char-level parser gets for free.
- **`**` wildcard.** The lexer folds `**` into `BadSymbol` for expression baddies; the path rule needs a `GATE` to reinterpret it as a wildcard.
- **`true`/`false`/`null` as property names.** Excluded from `Word` to keep the literal alternatives unambiguous; upstream accepts `request.data.true`.
- **`3 . 14`.** The lexer cannot produce a float with interior whitespace. The spike detects `Number Dot Number` and reports a deliberate deviation. This is the trade-off called out in the ticket: it may be acceptable, but it is a language change, and it has to be in the deviation ledger.
- **`3.14`** works as a single token; `- 3.5` works naturally as unary minus + number.

The hand-written parser expresses each quirk as a branch at the point of use; no categories, no adjacency glue, no gates.

## What each choice means for the AST (#5)

Both spikes can carry spans on every node and keep expressions as trees. The hand-written parser's nodes are plain discriminated unions; Chevrotain's embedded actions return the same shapes, but the grammar is a class of `RULE` methods and the token vocabulary is a second source of truth. Either supports a faithful expression printer.

The hand-written option keeps the `parse(source) → { ast, diagnostics }` seam pure and dependency-free. The Chevrotain option keeps that seam but adds a parser class, a token vocabulary, and the recovery tuning above.

## Recommendation

**Hand-written recursive descent remains the recommendation.** The comparison did not show a maintainability win large enough to pay for the token-model accommodation:

- Both parse the corpus; that bar is met either way.
- The diagnostics headline — multi-error, positioned, expected/found — came free from the hand-written core and needed manual work on Chevrotain.
- The grammar is frozen at v2.0.19, so the usual hand-written risk (grammar churn) is absent; the parity oracle pins behavior.
- Chevrotain's dependency is healthy, but it is a runtime dependency with a Node ≥ 22 floor and a second grammar model to learn.

The honest counterpoint: Chevrotain is a maintained library with a real recovery engine, and the spike's manual sync is ~30 lines. If the team weights "library over hand-rolled" above model fit, Chevrotain is viable — budget the `Word`/`PathChar` categories, the `**` gate, the spaced-float deviation, and the recovery sync in the spec. The hand-written spike's recovery is already the shape the real parser needs.

**If the spaced-float quirk is the deciding factor:** it is a one-line branch in the hand-written parser (`parseNumber` already handles it) and a documented deviation in Chevrotain. It should not decide the technology on its own.
