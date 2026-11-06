# Backwards compatibility tests

The backwards compatibility tests are the upstream Fireward test suites, ported to vitest. This
directory holds the vendored fixtures and the ported golden tests. The rewrite's
own tests live in `test/unit/`.

## Upstream provenance

- Repository: [bijoutrouvaille/fireward](https://github.com/bijoutrouvaille/fireward)
- Commit: [`ac14c5fa21596a10a15ede30a7b7fb737a4aee8d`](https://github.com/bijoutrouvaille/fireward/tree/ac14c5fa21596a10a15ede30a7b7fb737a4aee8d)
- npm release: `fireward` 2.0.19 (published 2021-10-20)
- Licence: MIT, © 2017–2020 Bijou Trouvaille

The fixtures below were copied unedited from that commit. No Haskell source is
vendored. The upstream clone is not required at test time; every fixture the
backwards compatibility tests need is committed here.

### MIT notice

```text
Copyright 2017 github@bijoutrouvaille

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## What is vendored

| Location                                          | Files | Upstream source                                                                |
| ------------------------------------------------- | ----- | ------------------------------------------------------------------------------ |
| `test/backwards-compatibility/fixtures/upstream/` | 10    | `examples/*.ward` (9) plus `test/fixtures/indent.rules`                        |
| `test/e2e/wards/`                                 | 18    | `integration/wards/*.ward` (9) plus the generated `integration/wards/*.ts` (9) |

`examples/indent.ward` and `test/fixtures/indent.ward` are byte-identical, so a
single `indent.ward` serves both the example corpus and the `indent.rules`
golden pair. `smoke-test.ward` is the 74 KB compatibility corpus (74,882 bytes).

`integration/default.rules` is **not** vendored: it is stale output from an
older generator. Do not use it as a golden.

`test/backwards-compatibility/fixtures.spec.ts` is the integrity check. It pins the file
inventory, the nine-plus-nine fixture counts, the smoke corpus size, and the
absence of Haskell source.

### TypeScript trailing newlines

Spec §3.2's "no trailing newline" rule describes the rules generator and the
CLI's write of that string. The TypeScript generator mirrors upstream
`joinLines`: every non-type top-level declaration contributes a newline, so the
committed `test/e2e/wards/*.ts` snapshots end with blank lines (for example,
`const.ts` ends with six). `test/backwards-compatibility/ts-generator.spec.ts` compares every
snapshot byte-for-byte and fails with a diff rather than rewriting it.

## Ported / skipped / replaced

This table is complete: every upstream suite is accounted for. It is seeded
from `docs/spec.md` §7.4 and finalized against the upstream `test/` directory at
the pinned commit. A skipped test must be justified by dead code, a different
architecture, or a replaced assertion. No skip hides a behavioural difference —
that would need a `docs/deviations.md` entry. The [audit summary](#audit-summary)
reconciles the counts to the upstream 182 Haskell `it`s and 64 e2e `it`s.

| Upstream suite      | ~its | Disposition                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ParserSpec`        | 26   | **Skipped.** Tests the Haskell combinator library, which does not exist. Replaced by `test/unit/` tests for the cursor, expected sets, and recovery (see below).                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `ExprParserSpec`    | 53   | **Ported** 44 round-trip assertions (43 unique inputs; upstream repeats one) and 2 AST assertions in `test/backwards-compatibility/expr-parser.spec.ts`. 6 error-position assertions **replaced** by `test/unit/expression-diagnostics.spec.ts`; the `passes for now` placeholder is **skipped**.                                                                                                                                                                                                                                                                                          |
| `RuleParserSpec`    | 58   | **Ported** 31 AST-equality assertions to the new node shapes in `test/backwards-compatibility/rule-parser.spec.ts`, plus 2 quoted-field-name preservation assertions. 11 parser error assertions **replaced** by diagnostics tests; 6 assertions (the `number` check and five invalid quoted names) moved to validator acceptance for FW206/FW207; 5 `escape`-helper tests **skipped** (dead code). The plain quoted-name assertion and the two single-quoted-string assertions in the upstream `escape` describe are covered by `test/unit/types.spec.ts` and `test/unit/cursor.spec.ts`. |
| `RuleGeneratorSpec` | 27   | **Ported** all 26 exact-output goldens in `test/backwards-compatibility/rule-generator.spec.ts`, including the two typed-path goldens (`match x is X …`), `indent.ward`/`indent.rules`, and the smoke compile. The error assertion is **replaced** by a diagnostics test.                                                                                                                                                                                                                                                                                                                  |
| `TSGeneratorSpec`   | 8    | **Ported** all 8 exact-output goldens in `test/backwards-compatibility/ts-generator.spec.ts`, plus the byte-for-byte `test/e2e/wards/*.ts` snapshot comparison and the smoke TS compile.                                                                                                                                                                                                                                                                                                                                                                                                   |
| `LocSpec`           | 6    | **Skipped.** Tests dead location-diffing code.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `LogicPrinterSpec`  | 2    | **Skipped.** Tests an unused pretty-printer.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `RuleLangSpec`      | 1    | **Skipped.** Tests an internal CodePrinter that the rewrite does not have.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `OptionParserSpec`  | 1    | **Skipped.** Upstream is a single placeholder assertion (`1 \`shouldBe\` 1`); there is no option-parser behaviour to port. The rewrite's CLI contract is covered by `test/unit/cli-args.spec.ts` and the CLI suites (see below).                                                                                                                                                                                                                                                                                                                                                           |
| `integration/` e2e  | ~64  | **Adopted** with refreshed deps and a patched harness. The nine behavioural specs live in `test/e2e/test/`; see `test/e2e/README.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

The upstream `test/` directory contains `ParserSpec`, `ExprParserSpec`,
`RuleParserSpec`, `RuleGeneratorSpec`, `TSGeneratorSpec`, `LocSpec`,
`LogicPrinterSpec`, `RuleLangSpec`, and `OptionParserSpec`; the `integration/`
directory supplies the e2e suite. Every one is listed above. The upstream
`Spec.hs` runner is not a suite and has no tests of its own.

## Audit summary

Audited against the upstream `test/` and `integration/test/` directories at the
pinned commit. The upstream suite has **182 active Haskell `it`s** and **64 e2e
`it`s**. `ParserSpec.hs` declares 27 `it`s, but one is commented out upstream
(the `space`/line-comment case), so 26 are active; `Spec.hs` is the runner and
has no tests.

| Upstream suite      | Active its | Ported / covered | Replaced | Skipped |   Total |
| ------------------- | ---------: | ---------------: | -------: | ------: | ------: |
| `ParserSpec`        |         26 |                0 |       26 |       0 |      26 |
| `ExprParserSpec`    |         53 |               46 |        6 |       1 |      53 |
| `RuleParserSpec`    |         58 |               36 |       17 |       5 |      58 |
| `RuleGeneratorSpec` |         27 |               26 |        1 |       0 |      27 |
| `TSGeneratorSpec`   |          8 |                8 |        0 |       0 |       8 |
| `LocSpec`           |          6 |                0 |        0 |       6 |       6 |
| `LogicPrinterSpec`  |          2 |                0 |        0 |       2 |       2 |
| `RuleLangSpec`      |          1 |                0 |        0 |       1 |       1 |
| `OptionParserSpec`  |          1 |                0 |        0 |       1 |       1 |
| **Haskell total**   |    **182** |          **116** |   **50** |  **16** | **182** |
| `integration/` e2e  |         64 |               64 |        0 |       0 |      64 |

Definitions:

- **Ported / covered**: the upstream assertion exists in the backwards compatibility suite, or
  its behaviour is covered by a named unit test. `ParserSpec`'s 26 assertions
  are listed as replaced because the Haskell combinator suite is not ported, but
  every behaviour is covered by `test/unit/cursor.spec.ts`,
  `test/unit/expressions.spec.ts`, `test/unit/types.spec.ts`,
  `test/unit/rules.spec.ts`, and `test/unit/recovery.spec.ts`.
- **Replaced**: the assertion is deliberately rewritten as a structured
  diagnostic or CLI-contract test; the upstream additive-offset positions are
  not preserved (D11).
- **Skipped**: no behavioural assertion remains, and the reason is dead code,
  an unused internal printer, or a placeholder. Every skip is listed in the
  disposition table above; none hides a behavioural difference.

### Audit checklist

- [x] Every upstream suite is listed in the disposition table.
- [x] Haskell counts reconcile to 182 active `it`s; e2e counts reconcile to 64.
- [x] `ExprParserSpec` round-trip strings are ported exactly; only the
      error-position assertions are replaced.
- [x] `RuleGeneratorSpec` and `TSGeneratorSpec` exact-output goldens are ported
      verbatim, including `indent.rules`, the typed-path goldens, and the smoke
      compile.
- [x] All nine e2e specs are present with 64 behavioural assertions; the only
      adaptation is D25 (`arraysAndTuples` derived source).
- [x] The only skipped tests are dead code, unused internals, and placeholders;
      the two string tests in the `escape` describe are covered by unit tests.
- [x] Fixtures are byte-for-byte upstream; the manifest pins sizes and hashes.
- [x] `smoke-test.ward` compiles to rules and TypeScript with zero diagnostics.
- [x] The full backwards compatibility suite is green locally on Node 22 and Node 24; the CI matrix
      runs the same suites.

### ParserSpec skip

`ParserSpec` tests the Haskell combinator library (`getc`, `sat`, `char`, `digit`,
`<|>`, `some`, `many`, `optional'`, `token`, `symbol`, `grouped`, `whileNot`,
`charIn`, `enum`, `manywith`, `somewith`, `require`). The rewrite is a
hand-written recursive-descent parser (ADR-0003), so there is no combinator
library to test. The behaviours are covered by:

| Upstream behaviour                                                                 | Replacement                                                                                                       |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `getc`, `sat`, `char`, `digit`, alternation, `some`, `many`, `optional'`           | `test/unit/cursor.spec.ts` (advance, peek, take helpers, soft failures)                                           |
| `token`, `symbol`, `grouped`, `whileNot`, `charIn`, `enum`, `manywith`, `somewith` | `test/unit/cursor.spec.ts`, `test/unit/expressions.spec.ts`, `test/unit/types.spec.ts`, `test/unit/rules.spec.ts` |
| `require` and failure positions                                                    | `test/unit/parser-diagnostics.spec.ts` expected-set tests and `test/unit/recovery.spec.ts`                        |
| `space` and comments                                                               | `test/unit/cursor.spec.ts`                                                                                        |

The upstream failure positions are additive offsets; they are not ported. The
rewrite reports absolute spans and expected sets instead.

### OptionParserSpec skip

`OptionParserSpec.hs` is a 314-byte placeholder: its only assertion is
`1 \`shouldBe\` 1`. It does not call `getOpt`, construct an `Options` value, or
exercise any CLI behaviour, so there is nothing behavioural to port. The
rewrite replaces it with contract tests at the two CLI seams:

| Seam                      | Coverage                                                                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `parseArgs`               | `test/unit/cli-args.spec.ts` — flags, aliases, attached values, `--`, last-wins, errors, help/version ordering |
| `run` (streams and files) | `test/unit/cli-help.spec.ts`, `cli-io.spec.ts`, `cli-exit-codes.spec.ts`, `cli-internal-error.spec.ts`         |

No upstream assertion is dropped: the placeholder asserted nothing about the
CLI. The rewrite's CLI contract is stricter than upstream (see D01–D10, D23,
D24 in `docs/deviations.md`).

### RuleParserSpec disposition

- 31 AST-equality assertions are translated to the new node shapes in
  `test/backwards-compatibility/rule-parser.spec.ts`. Expression subtrees are compared
  structurally because the rewrite stores trees where upstream stored printed
  strings.
- 2 quoted-field-name preservation assertions are ported in the semantic
  describe (`"hello."` and `"hello\""`). The plain `"hello"` case is covered by
  `test/unit/types.spec.ts`.
- 11 parser error assertions are replaced by diagnostics tests in the same
  file. The upstream additive-offset positions are not ported.
- 6 assertions are moved to validator acceptance: the `number` check and five
  invalid quoted field names. FW206 and FW207 are semantic checks in
  `validate.ts` (spec §4.9), so the parser must build the nodes and the
  validator reports them.
- FW203 (read+write on a typed path) is a semantic error. Two vendored fixtures
  contain the upstream pattern and therefore do not compile:
  `test/e2e/wards/arraysAndTuples.ward` (four typed paths) and
  `test/backwards-compatibility/fixtures/upstream/complete.ward` (the typed `/users/{userId}`
  path). The e2e/backwards compatibility harness must expect the diagnostic or use a derived
  copy; the vendored files stay byte-for-byte.
- 5 `escape`-helper tests are skipped: they target `Combinators.escape`, which
  has no equivalent. The two string tests in the upstream `escape` describe are
  covered by `test/unit/cursor.spec.ts` and the expression-parser string
  round-trips; the only escape rule that survives (`\<delim>` inside a quoted
  string) is covered by the cursor string tests.

`test/backwards-compatibility/parser-fixtures.spec.ts` additionally parses all 18 vendored
`.ward` fixtures (nine examples, nine integration wards) with zero diagnostics.

## Provenance rules

- Fixtures are copied byte-for-byte. Do not edit a fixture to make a test pass.
- When a generator golden changes intentionally, regenerate the snapshot and
  add a `docs/deviations.md` entry if the change is a deviation.
- Ported tests keep upstream semantics; only the test framework and node shapes
  change. `ExprParserSpec` round-trip strings are ported exactly.
- The upstream source at the pinned commit is the tie-breaker for generator
  behaviour the spec does not spell out (`docs/spec.md` §7.6).

## Fixture manifest

| File                                                             | Bytes | SHA-256                                                            |
| ---------------------------------------------------------------- | ----- | ------------------------------------------------------------------ |
| `test/backwards-compatibility/fixtures/upstream/array.ward`      | 52    | `aa97445e0c8cb73c7b98ace21d7cda6663c7affb1b1af7c55d71ab06ac949e4b` |
| `test/backwards-compatibility/fixtures/upstream/complete.ward`   | 1500  | `c330bd064934a5b172054791ef06d2c1823e49637cfc2a29f940cfb185d5f1a5` |
| `test/backwards-compatibility/fixtures/upstream/const.ward`      | 192   | `fd917fbf06c11f63a4845f9fc1f889475d33a02bd4624f7f883075941273ca87` |
| `test/backwards-compatibility/fixtures/upstream/indent.rules`    | 673   | `58956a5ef345d745d56e6dfd990dd27f305d2f379db169937c26a920026bd722` |
| `test/backwards-compatibility/fixtures/upstream/indent.ward`     | 120   | `8903ce280ccb1d4560a819bcbbd8e48e8180bb3f0bee19e7f08ccbaa79f829d6` |
| `test/backwards-compatibility/fixtures/upstream/integ.ward`      | 50    | `fefa1aa3e16ff06c6d9be8f98f2217681cd4f3da73719985b57b551641208eea` |
| `test/backwards-compatibility/fixtures/upstream/map.ward`        | 86    | `d9cdd8ee10ca78b600077ceb31994e265958373d2ba0e01f6e8e18dd0734743c` |
| `test/backwards-compatibility/fixtures/upstream/simple.ward`     | 169   | `92e551a0a255189d112041b5ca70ede59f9840d4ef91998e8582121850c53227` |
| `test/backwards-compatibility/fixtures/upstream/small.ward`      | 73    | `3b4ec08cc7767bb1e52df3c63487c7dd9de6bd640a8cdd2f279c0110b804e66c` |
| `test/backwards-compatibility/fixtures/upstream/smoke-test.ward` | 74882 | `3c773fbe066a5ad9e937766ebb0af2802920587106690b1807d0f0ef3f498a92` |
| `test/e2e/wards/arraysAndTuples.ward`                            | 480   | `10d27d42bbb961b6e67dd7aa963356778d42417ed90763b31c20698e9ec3186c` |
| `test/e2e/wards/arraysAndTuples.ts`                              | 1820  | `ef31cb684d337de25d39db6241b387fb6da8df72448782ccc3f47db7527c84e0` |
| `test/e2e/wards/const.ward`                                      | 757   | `95793d79db91602e2ecbde9e870190d9766eb59a375284ba111aee355b2dabc9` |
| `test/e2e/wards/const.ts`                                        | 1756  | `c9e3a7256f70bd33674f55727c9cfa22fadc4d7a00bf8ade05a87ff77f7a6cc7` |
| `test/e2e/wards/expressions.ward`                                | 425   | `38b5d976e71d5d95a00e1565fb58abaa37bdf687223b68337f0fa0e9a07052c3` |
| `test/e2e/wards/expressions.ts`                                  | 1111  | `3ab977a6e06e9986e983366847c6cd83d021279a5ba948f09a3399c9ed4ae1a6` |
| `test/e2e/wards/logic.ward`                                      | 282   | `54de1ea4252ced81b0a4f907bef91d0b62fae55e6b471ad3013c8aa1ca3581c5` |
| `test/e2e/wards/logic.ts`                                        | 1303  | `3fa409141b85da22fda1248cdb191a0f125a94cdeb30264c04e5a230e5940201` |
| `test/e2e/wards/optionalTypes.ward`                              | 212   | `d432dfda3234860ee97ff48282d828b9f406b3ce97e0ed5c8c6f58c3afa269f7` |
| `test/e2e/wards/optionalTypes.ts`                                | 1348  | `7f891665da069f2a4a6a8896bf28b789e6ae8beffc5655ba67c16def4dc3a36d` |
| `test/e2e/wards/paths.ward`                                      | 770   | `f85b62dfa5ac3fd79013f14be253b19f7a40b2ffe0bf988fc039e49aba21e13c` |
| `test/e2e/wards/paths.ts`                                        | 1114  | `5fb587db2906e6deda6d386ec4bd1010d18ca207043cbfc9ab6bac27e4564559` |
| `test/e2e/wards/primitiveTypes.ward`                             | 1120  | `5714c12de759bf407af129672254e262051392cb3fac4aa31d332b05809309ef` |
| `test/e2e/wards/primitiveTypes.ts`                               | 2203  | `e22046f3cf71b7cf749a25b5b7156be45bc88babbda84eb3ec6a2274d56e6199` |
| `test/e2e/wards/simple.ward`                                     | 226   | `e99616a77393a254383450f00e02e3381a12c3b73cb6c55c59fbe9e50b56e980` |
| `test/e2e/wards/simple.ts`                                       | 1302  | `c188f8668e54882c4590c14373e372a16918522ca7dbaaace1340029ef5ad163` |
| `test/e2e/wards/validations.ward`                                | 300   | `2d9b26982fbb7ff2fe98399250fa33a5a86b4f1025eef392b025bbab516e7281` |
| `test/e2e/wards/validations.ts`                                  | 1219  | `5334b6eb3299607dda1bea3efabe47c6a646b619d2b75b00c49bf5024f3375ec` |
