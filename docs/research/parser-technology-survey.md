# Parser technology survey for the `.ward` grammar

Provenance: research session resolving [#2 — Survey parser technologies for the .ward grammar](https://github.com/matt-oakes/fireward.ts/issues/2), carried out 2026-11-01. Every library fact below was checked against first-party sources on that date — the projects' own documentation in their repositories, the npm registry and npm downloads APIs (download figures are for the week 2026-10-23 → 2026-10-29), GitHub repository metadata via the API, and the projects' issue trackers. Claims marked *judgment* are the author's assessment, not a sourced fact. Companion document: [`fireward-upstream-analysis.md`](./fireward-upstream-analysis.md) — its §2 defines the error-model flaws this rewrite must fix, its §3 is the grammar surface being parsed, and its §9 lists the acceptance quirks. Vocabulary per [`GLOSSARY.md`](../../GLOSSARY.md).

**Recommendation in one line: build the parser as hand-written recursive descent with an explicit diagnostics/recovery core.** Full ranking and reasoning in §3; handoff notes for the next tickets in §4.

## 0. Requirements, as scored

The ticket's constraints, restated as a rubric. R1–R3 together are the rewrite's headline fix and are treated as critical; they come from [the map](https://github.com/matt-oakes/fireward.ts/issues/1)'s standing preferences and [upstream analysis §2](./fireward-upstream-analysis.md#2-the-parser--implementation-and-exactly-where-error-handling-falls-short).

| # | Requirement | Weight | Source |
|---|---|---|---|
| R1 | Multi-error recovery in one run | **critical** | map standing preferences; upstream §2c "one error per file, ever" |
| R2 | "Expected X, found Y" messages | **critical** | map; upstream §2c "no expected-token sets" |
| R3 | Exact line/column positions | **critical** | upstream §2b — additive-delta positions are the flaw; `failWith` reports (0,0) |
| R4 | Char-level grammar, no lexer | strong | upstream §3 — the parity quirks live at char level (§9: `3 . 14` is a float) |
| R5 | AST preserves source order well enough for the canonical round-trip printer | **critical** | upstream §3.5 canonicalization warning; §9 architecture quirk |
| R6 | TypeScript typed AST access | strong | Node ESM + TS + vitest runtime |
| R7 | Node ESM + TS + vitest; low build/distribution complexity | strong | map |
| R8 | Prefer a well-maintained library over hand-rolled | standing preference | map pragmatic dependency ethos |
| R9 | LSP / syntax highlighting possible later; incremental parsing a plus, not a requirement | plus | map out-of-scope section |

## 1. Scoring table

✓ = meets it well · △ = partially / with friction or DIY work · ✗ = does not meet it. "Health" is maintenance status, not popularity (see §2 for the numbers behind each cell).

| Candidate | R1 multi-error | R2 expected/found | R3 positions | R4 char-level | R5 round-trip | R6 typed AST | Health | Build complexity | R9 incremental |
|---|---|---|---|---|---|---|---|---|---|
| **Hand-written RD + recovery core** | ✓ full control | ✓ full control | ✓ full control | ✓ | ✓ spans + raw text | ✓ | n/a — your code | none | ✗ (re-parse fine at .ward sizes) |
| **Chevrotain 13** | ✓ built-in | ✓ "Expecting…" | ✓ offsets+lines+cols | ✗ lexer-first | △ via token images | ✓ TS-native, CST d.ts gen | ✓✓ active | low (runtime lib) | ✗ |
| **Lezer** | ✓ error nodes | ✗ out of scope by design | ✓ offsets (line/col via host) | ✓ lexer-less | ✓ full tree | △ name-based tree | ✓ active (self-hosted) | medium (generator step) | ✓✓ best-in-class |
| **Peggy 5** | ✗ (△ DIY gymnastics) | ✓ single error | ✓ offset+line+col | ✓ PEG | ✓ `$` + `location()` | △ `--dts` per-rule strings / ts-pegjs | ✓ active | low-medium (codegen) | ✗ |
| **tree-sitter** | ✓ ERROR nodes | ✗ (open request since 2019) | ✓ bytes + row/col points | △ context-aware lexing | ✓ full CST | △ node-types.json / queries | ✓✓ very active | **high** (native/WASM toolchain) | ✓✓ best-in-class |
| **JS combinator libs** | ✗ none in class | △ single, furthest-failure | ✓ | ✓ | ✓ | ✓ TS-typed (parsimmon) | ✗ unmaintained/dormant | none | ✗ |
| **nearley** | ✗ throws once | ✓ "expecting to see one of…" | ✓ offset; caret snippet | ✓ Earley | △ postprocessor tokens | ✗ untyped | ✗ dormant since 2020 | low (compile step) | ✗ (streaming ≠ incremental) |

## 2. The candidates

### 2.1 Hand-written recursive descent with an explicit diagnostics/recovery core

Not a library — the baseline the libraries must beat. Modeled on how production compilers do exactly this job.

- **What it looks like here:** a small parser core (cursor over the source, absolute offset tracking, a diagnostics accumulator) plus recursive-descent functions mirroring the upstream grammar layers — `Parser.hs` primitives → `Combinators.hs` → `ExprParser.hs` → `RuleParser.hs` (upstream §1, §2.1). The original's whole parsing layer is ~28 KB of Haskell across four files; *judgment:* a TS equivalent with a real diagnostics core is plausibly 1.5–2.5k LoC. The upstream test suite is ~180 golden tests plus the 74 KB `smoke-test.ward` corpus (upstream §5, §9) — the parity oracle pins behavior.
- **Diagnostics quality:** full control. The two mechanisms that fix upstream §2's flaws have decades-old precedent: furthest-failure tracking with expected-token sets (the Parsec/Megaparsec model; the original itself cites Hutton & Meijer's "Monadic Parsing in Haskell" as its inspiration — upstream §2.1) and absolute positions. Precedent for multi-error + expected/found + exact spans in hand-written parsers: **Babel** — `errorRecovery: true` "will store the parsing error and try to continue parsing the invalid input file. The resulting AST will have an `errors` property representing an array of all the parsing errors," with machine-readable error codes (`code`/`reasonCode`, e.g. `MissingSemicolon`) and `locations`/`ranges` options putting `loc`/`range` on every node ([@babel/parser docs](https://babeljs.io/docs/babel-parser)); **TypeScript** — hand-written recursive descent ([src/compiler/parser.ts](https://github.com/microsoft/TypeScript/blob/main/src/compiler/parser.ts)) famously reporting many errors per run in "',' expected" style; Babel's AST spec is the span-carrying-node precedent (`Node { type, loc }`, `Position { line, column }` — [ast/spec.md](https://github.com/babel/babel/blob/main/packages/babel-parser/ast/spec.md)).
- **Recovery model:** you choose the sync points, which for `.ward` are obvious from the grammar shape (top-level `type`/`function`/`match`/option-var starts; `}`/`;` inside blocks; `,`/`)`/`]` inside expressions). Babel's `errorRecovery` is the existence proof that hand-written recovery collects multiple errors into an AST `errors` array.
- **Incremental:** none — but `.ward` files are configuration files (74 KB is the extreme real-world corpus); re-parsing whole documents is what any editor integration would do at these sizes. Not blocked for the LSP/highlighting future (§4.4).
- **TS-friendliness:** the AST is your discriminated unions; spans and raw token text are fields like Babel's. This is the round-trip story: nodes carry `loc` plus the exact operator/keyword spelling, so the canonical printer (the mirror of upstream `ExprPrinter`) reproduces token order faithfully — the same parse→normalize→re-print architecture the original already proves works (upstream §9).
- **Maintenance & license:** your own MIT code; no dependency to go dormant. The classic hand-written risk — grammar churn making the parser expensive to evolve — is absent here: the compat bar freezes the grammar at upstream v2.0.19 (a dormant project), and any deliberate deviation lands in the deviation ledger.
- **Build/distribution:** nothing. Pure TS, Node ESM, vitest-friendly pure `parse(source) → { ast, diagnostics }`.

### 2.2 Chevrotain 13.2.0

- **What it is:** self-described as "a high performance fault tolerant javascript parsing DSL for building recursive descent parsers" ([package.json](https://unpkg.com/chevrotain@13.2.0/package.json)) — an LL(k) engine you drive with DSL methods (`RULE`/`CONSUME`/`OR`/`MANY`…) at runtime, no codegen.
- **Health:** very active — npm 13.2.0 published 2026-08-01; repo last pushed 2026-10-31; 2,816 stars; 16.7M weekly downloads. License **Apache-2.0** (permissive, explicit patent grant; compatible with an MIT project, needs NOTICE-style attribution). Caveats: `engines: { node: ">=22.0.0" }` and ESM-only packaging whose exports map routes both `import` and `require` to ESM files, relying on `require(esm)`.
- **Diagnostics quality:** the reason it's the library fallback. Errors carry positions — tokens track offsets, lines and columns by default ([position tracking](https://chevrotain.io/docs/features/position_tracking.html)) — and messages are "Expecting: X, Y" shaped, customizable via `IParserErrorMessageProvider` or per-DSL-method `ERR_MSG` ([custom errors](https://chevrotain.io/docs/features/custom_errors.html)).
- **Recovery model:** the most complete of any option surveyed — [fault tolerance](https://chevrotain.io/docs/tutorial/step4_fault_tolerance.html) is ANTLR3-style single-token **insertion**, single-token **deletion**, **repetition re-sync**, and **general re-sync** (skip to the closest viable rule on the stack), collects multiple errors in `parser.errors`, and is configurable per-parser (`recoveryEnabled`) and per-rule (`resyncEnabled`), with `recoveryValueFunc` for embedded actions. The docs are candid about the cost: recovered CST nodes carry a `recoveredNode` flag and **may lack children** — downstream code "must not assume certain content is always present" — and "between-rules" recovery "tends to lose more of the original input". That's the exact upstream failure shape ("silently generates erroneous output") if left unconfigured.
- **Incremental:** none.
- **TS-friendliness:** written in TypeScript, typed API, and `@chevrotain/cst-dts-gen` generates `.d.ts` for your CST. Real typed-AST story.
- **Build/distribution:** runtime library, no codegen; grammar executes at import time (initialization performance is a documented topic; irrelevant for a one-shot CLI). Clean for Node ESM modulo the Node ≥ 22 floor.
- **Char-level fit / round-trip:** the mismatch. Chevrotain is lexer-assisted — there is no character-level mode; every construct must become a token or a parser-rule over tokens. The `.ward` acceptance quirks all become token-model decisions: floats accept interior whitespace (`3 . 14` is 3.14; `- 3.5` — upstream §9), so a float "token" needs a whitespace-tolerant custom pattern or NUM-`.`-NUM gluing in rules; `/` is division *or* the start of a path literal `/docs/$(a)/123` depending on parser context; `.` chains member access on non-variable primaries; field names may be quoted Unicode strings. All expressible — but each quirk gets decided twice (token pattern + rule), and mistakes silently change the accepted language. Round-trip itself is fine (token images + offsets reconstruct source exactly).

### 2.3 Lezer (`@lezer/generator` 1.8.1 + `@lezer/lr` 1.4.12 + `@lezer/common` 1.5.5)

Marijn Haverbeke's LR+GLR parser system powering CodeMirror 6. Lexer-less: tokens are regular-language rules inside the same `.grammar` file, with contextual tokenization, external tokenizers, `@specialize` for keywords, and `@skip` for whitespace/comments — genuinely char-level.

- **Health:** active — `@lezer/lr` 1.4.12 published 2026-10-30; MIT; 22.6M weekly downloads. Process caveat: development moved off GitHub to self-hosting ([code.haverbeke.berlin/lezer](https://code.haverbeke.berlin/lezer)); all 23 repositories in the `lezer-parser` GitHub org are **archived** (as of 2026-04-15, per the GitHub API). npm publishing and the [discuss forum](https://discuss.codemirror.net/c/lezer) remain healthy; issue filing now happens on the self-hosted instance.
- **Diagnostics quality:** the gap, and it is by design. The author, on "How to get usable error messages?" ([issue #37](https://github.com/lezer-parser/lezer/issues/37), closed): **"Detailed error messages are out of scope for this package. Strict mode is sort of an afterthought, not really used in the main application (editor tooling) of this system."** The shipped types agree: `@lezer/lr` 1.4.12's `ParserConfig` exposes only `strict` (throw instead of recover) — there is no expected-token API, and `getName()` only works when the parser was generated with the debug `--names` flag ([`dist/index.d.ts`](https://unpkg.com/@lezer/lr@1.4.12/dist/index.d.ts)). You can locate errors (error nodes carry offsets; line/col via the host), but "expected X, found Y" is not provided and would mean poking parser internals.
- **Recovery model:** excellent and always-on — the parser "will proceed through any text, no matter how badly it fits the grammar"; skipped/ignored input is wrapped in error nodes ([guide](https://lezer.codemirror.net/docs/guide/#error-recovery)). Multiple error nodes per tree are possible.
- **Incremental parsing:** best-in-class — the design goal. Tree fragments plus changed ranges; repetition nodes are stored as balanced subtrees to make reuse cheap ([guide](https://lezer.codemirror.net/docs/guide/#incremental-parsing)).
- **TS-friendliness:** trees are compact, position-based, and explicitly **not abstract** — "The use case guiding the design of this library is an editor system" (guide). Node types are name-based; you write a cursor/visitor to convert into a typed AST. `lezer-generator` can emit TypeScript (`--typeScript`).
- **Build/distribution:** a build-time generator step (CLI `lezer-generator`) producing a parser module; `@lezer/lr` is a tiny pure-JS runtime. Clean for Node ESM.
- **Round-trip:** the tree covers all input in source order (skipped whitespace is omitted unless the skip token is capitalized) — printer-friendly.

### 2.4 Peggy 5.1.1

The maintained successor of PEG.js; PEG grammars are char-level with no lexer — a natural shape for the `.ward` grammar.

- **Health:** active — npm 5.1.1 published 2026-10-20; repo pushed 2026-10-24; 1,186 stars; MIT; 691K weekly downloads.
- **Diagnostics quality:** good, for a single error. A failed `parse()` throws one `SyntaxError` carrying `location`, `expected`, `found`, `message`, `diagnostic`, and a `format()` that renders a caret snippet (`Expected ";" or "{" but "x" found.` with underlines — [docs](https://peggyjs.org/documentation.html#error-messages)). `location()` gives `{ offset, line, column }` (1-based line/col) anywhere in actions; `error()`/`expected()` raise custom errors. Human-readable rule names steer *where* and *what* is reported (documented, with surprising side effects).
- **Recovery model:** none built in. The maintainers' answer to "Plans for error recovery?" ([#173](https://github.com/peggyjs/peggy/issues/173), closed) is a do-it-yourself pattern — grammar alternatives like `e:(expr / '' { report("expected expression after `(`") })` where `report()` records an error and parsing continues — with a follow-up discussion (#589) rather than a shipped feature. Multi-error output is *possible* but every error point must be hand-annotated, spans are manual, and the pattern's own author concedes it "becomes very cumbersome / hard to keep track of" for real grammars.
- **Incremental:** none.
- **TS-friendliness:** `--dts` generates a `.d.ts` for the parser with `--return-types` mapping rule names to type strings (`any` by default — [docs](https://peggyjs.org/documentation.html#typescript-types)). The third-party [`ts-pegjs` plugin](https://github.com/metadevpro/ts-pegjs) (active: 4.2.3 published 2026-10-28, MIT) generates full TS AST interfaces. Workable, not first-class.
- **Build/distribution:** clean codegen story — `npx peggy` at build time, zero runtime dependency, `es`/`commonjs`/`umd` formats, source maps, dev-only dependency.
- **Round-trip:** good — `$` expressions return matched text, `location()`/`range()` give exact spans.

### 2.5 tree-sitter

The editor-grade parser generator (GLR, context-aware lexing) used by GitHub, Neovim, and others. Grammars are authored in a JS DSL, compiled to C, and consumed via native bindings or WASM.

- **Health:** the best-maintained project surveyed — `tree-sitter/tree-sitter` 27,350 stars, pushed 2026-11-01, MIT; `web-tree-sitter` 0.27.1 (2026-10-08, 9.2M weekly downloads) and `tree-sitter` Node bindings 0.25.1 (2026-07-28, 4.1M weekly downloads).
- **Diagnostics quality:** positions are excellent (bytes plus row/column points on every node — [docs](https://tree-sitter.github.io/tree-sitter/using-parsers)); expected-token messages do not exist: "Helpful parser error messages" has been **open since 2019** ([#255](https://github.com/tree-sitter/tree-sitter/issues/255)), with the author's answer: "Tree-sitter doesn't currently have this feature… Right now, Tree-sitter just tries to *repair* the error so that it can give you back a syntax tree that works for the rest of the file." (Expected-token messages "would be a good feature to add.")
- **Recovery model:** always-on ERROR/MISSING-node recovery, tuned for highlighting robustness ("Robust enough to provide useful results even in the presence of syntax errors" — [docs](https://tree-sitter.github.io/tree-sitter/)); there is even an error-corpus testing tool ([test/fixtures/error_corpus](https://github.com/tree-sitter/tree-sitter/blob/master/test/fixtures/error_corpus/readme.md)). It recovers to keep the tree useful, not to explain the error.
- **Incremental parsing:** best-in-class — `edit` the old tree, re-parse, share structure ([docs](https://tree-sitter.github.io/tree-sitter/using-parsers)).
- **TS-friendliness:** the tree is an untyped CST queried via S-expression queries; `node-types.json` exists precisely "to generate type declarations in statically-typed programming languages" ([docs](https://tree-sitter.github.io/tree-sitter/using-parsers)) — i.e., typed access is a codegen step, not an API.
- **Build/distribution:** the disqualifier for this project. The Node binding is a native addon (`node-addon-api`, `node-gyp-build` — prebuilds or compile-on-install); the WASM route (`web-tree-sitter`) means shipping WASM runtime + grammar artifacts and keeping an emcc toolchain in CI. Fireward exists to replace a native-binary npm distribution with pure TypeScript (map Notes); tree-sitter reintroduces it.
- **Round-trip:** trivial — full-fidelity CST, every token a node.

### 2.6 JS parser-combinator libraries

The class closest in spirit to the original (which *is* a hand-rolled combinator library — upstream §2.1). Checked: parsimmon, arcsecond, parjs, typescript-parsec, and the Effect ecosystem's rumored parser.

- **Health:** the class's fatal weakness. [parsimmon](https://github.com/jneen/parsimmon) 1.18.1 last published 2021-12-20; its README states: **"!!! PARSIMMON IS CURRENTLY UNMAINTAINED !!!"** (558K weekly downloads are inherited usage, not maintenance). arcsecond 5.0.0 (2022-09; repo last pushed 2024-02). parjs 1.3.9 (2024-07; repo pushed 2025-11) is TS-first but niche (~7K weekly downloads). Microsoft's typescript-parsec 0.3.4 (2023-03) is dormant, and tokenizer-based. **`@effect/parser` does not exist on npm** (registry 404, checked 2026-11-01).
- **Diagnostics quality:** single error at the furthest failure, per library design (parsimmon exposes expected-descriptions at the failure point). No library in the class accumulates errors across a parse.
- **Recovery model:** none anywhere in the class. Multi-error recovery would be hand-built *on top of* a hand-rolled combinator layer — i.e., building the #1 option without the ecosystem support of an established library.
- **Incremental:** none.
- **TS-friendliness:** genuinely good (parsimmon's `Parser<T>`, parjs, ts-parsec are typed) — this is the class's one strength.
- **Build/distribution:** nothing; pure libraries. **Round-trip:** natural (you build the AST).
- *Judgment:* choosing this class would recreate upstream's exact architecture with its exact failure mode (§2's flaws are combinator-core flaws), minus the excuse that no alternative existed.

### 2.7 nearley 2.20.1

Earley parser — parses any context-free grammar, handles ambiguity and left recursion, streams input.

- **Health:** dormant. npm last published 2020-12-06 (92 versions); repo (`kach/nearley`, 3,737 stars, MIT) last pushed 2024-11-14 with 198 open issues. Its 11.9M weekly downloads are a reminder that download counts reflect usage graphs, not maintenance.
- **Diagnostics quality:** genuinely nice, one error at a time. A dead-end `feed()` throws with an `offset` and a caret snippet (`Syntax error at line 1 col 9` plus source lines and `^`), and the error text includes **"Instead, I was expecting to see one of the following: A <symbol> based on: <state stack>"** — expected sets from the Earley chart ([`lib/nearley.js`](https://github.com/kach/nearley/blob/master/lib/nearley.js)). The docs are explicit that "There is no way to recover from this by feeding more data" ([docs](https://nearley.js.org/docs/parser)); `save`/`restore` exists for rewinding with `keepHistory`.
- **Recovery model:** none built in. **Incremental:** none (streaming ≠ incremental editing). **TS:** a `@preprocessor typescript` directive types your *postprocessors*; the AST is whatever they return — untyped. The docs themselves carry a TS-import-format workaround, telling for how thin the TS story is.
- **Build/distribution:** `nearleyc` compile step, small runtime.
- **Round-trip:** spans are reconstructible from token data in postprocessors, but fiddly (postprocessors get token *values* and a reference index, not offsets).
- *Judgment:* Earley's superpowers — ambiguity, left recursion, CFG completeness — solve problems the `.ward` grammar does not have. (The project site claims effectively linear-time for LL(k) grammars via Joop Leo's optimizations, so performance is likely fine even on the 74 KB corpus — but the algorithmic generality is still a needless unknown here.) Its single thrown error is upstream's pain.

### 2.8 Considered and set aside

- **ANTLR 4 TypeScript target** — official ([doc](https://github.com/antlr/antlr4/blob/dev/doc/typescript-target.md)): the TS runtime is the JS runtime plus types, generating TS `Lexer`/`Parser`/`Listener`/`Visitor` via the **Java** `antlr4` tool at build time; lexer+parser model (`CharStream` → `CommonTokenStream`); `antlr4` npm runtime 4.13.2 (2024-08-03, BSD-3-Clause). ANTLR's recovery reports multiple errors with expected-token info — but the Java toolchain in a Node-only build, the lexer-first model (same char-level friction as chevrotain), and a heavyweight runtime put it strictly behind chevrotain for this project. Not evaluated further.
- **ts-pegjs** — covered under Peggy (§2.4); active, and worth knowing about *if* Peggy is ever chosen.
- **`@effect/parser`** — checked and does not exist on npm (404, 2026-11-01); noted because the Effect ecosystem occasionally gets suggested for this niche.

## 3. Ranked recommendation, with reasoning

**Ranking:** 1. hand-written recursive descent with a designed diagnostics core · 2. Chevrotain · 3. Lezer · 4. Peggy · 5. tree-sitter · 6. JS parser combinator libraries · 7. nearley.

### 3.1 Why hand-written wins this contest

1. **The critical requirement is rare.** R1+R2+R3 (multi-error + expected/found + exact positions) is offered by exactly one maintained library (Chevrotain) and by hand-writing. Every other candidate fails at least one — Lezer and tree-sitter by declared design (issues #37 and #255), Peggy/nearley/combinators by single-error models. So the real contest is hand-written vs Chevrotain, with Lezer the answer only if R9 (incremental/editor) were a requirement today rather than a later possibility.
2. **Hand-written fits the grammar's actual shape.** The `.ward` grammar is char-level with parity quirks that exist only at char level: whitespace inside floats (`3 . 14`), path literals with `$(...)` interpolation whose leading `/` is decided by context, `.`-chains, quoted Unicode field names, `:` inside path segments, comments as whitespace (upstream §3, §9). A recursive-descent parser expresses each quirk as a branch at the point of use. Chevrotain forces every quirk into a token-model decision made twice (pattern + rule), where a subtle mistake silently changes the accepted language — and Chevrotain's own between-rules recovery can drop input silently unless tuned per rule (§2.2). Given that the upstream pain includes "silently generates erroneous output," the tool whose recovery needs *taming* is the riskier default.
3. **The classic downside of hand-written parsers does not apply here.** Hand-writing is normally risky because grammars churn. This grammar is frozen by the compat bar (parity with dormant v2.0.19), and the ported parity oracle (~180 golden tests + the 74 KB corpus) pins behavior, so the parser is never unspecified code.
4. **The diagnostics experience is the product.** The map's headline pain is upstream's error model, and the rewrite's differentiator is the full-diagnostics standard (GLOSSARY). Owning the parser core means owning message shape, commit points, recovery boundaries, and rendering (ticket #4) without translating them through a tool's abstractions. The exact combination this project needs — multi-error collection + expected-token sets + exact spans + a faithful printer — is the combination Babel (errorRecovery + error codes + loc/range), TypeScript, and Prettier (spans → printing) already demonstrate in hand-written code, and — as this survey documents — in no JS parser library except chevrotain.

### 3.2 The tension with the standing "prefer well-maintained libraries" preference

This recommendation departs from the map's pragmatic dependency ethos for exactly one component, deliberately. The preference targets commodity machinery (CLI frameworks, testing, formatting) where a library amortizes maintenance across users. A language's parser plus its custom diagnostics model is core IP — the thing the rewrite exists to fix — not commodity machinery; Babel owning its parser is the canonical precedent. The departure's risks are contained: the grammar cannot churn (compat bar), behavior is pinned by the parity oracle, and the parser sits behind a pure `parse(source) → { ast, diagnostics }` interface, so a future swap (say, to chevrotain or Lezer) remains a bounded refactor rather than a rewrite. If the team wants a library anyway, **Chevrotain is the recommended fallback**, and the spec should budget for the token-model accommodation and the per-rule recovery tuning described in §2.2.

### 3.3 Risk register for the #1 choice, and mitigations

| Risk | Mitigation |
|---|---|
| An ad-hoc error model recreates upstream §2's flaws | The diagnostics core is *designed* (ticket #4), not accreted: absolute offsets + furthest-failure expected-sets are enforceable, testable properties (golden error tests, incl. exact message + position assertions, upstream's error tests are already transcribable — upstream §5.1) |
| Implementation effort | Bounded: est. 1.5–2.5k LoC for parser + core; the parity oracle makes correctness checkable; the grammar is small (the original's whole layer is ~28 KB of Haskell) |
| No incremental parsing for a later LSP | Out of scope by the map; re-parse is fine at `.ward` file sizes; the parser interface exposes positions, so LSP diagnostics don't need incremental parsing |
| Long-term maintenance of home-grown code | The grammar is frozen; the deviation ledger makes any future change explicit; module layout keeps the parser isolated (ticket #5) |

### 3.4 Why the others rank where they do

- **Chevrotain (#2):** would be #1 if the library preference were binding. Loses on model fit (lexer-first vs char-level quirks; recovery tuned for editors needing per-rule taming) and process caveats (Apache-2.0, Node ≥ 22, ESM-only). Wins on everything else — the only maintained library meeting the critical requirements out of the box.
- **Lezer (#3):** the best technology here for editors — incremental, robust recovery, lexer-less, healthy npm publishing — ranked #3 solely because the critical requirement is author-declared out of scope ("Detailed error messages are out of scope for this package", issue #37) and the GitHub mirrors' archival adds process friction. **Recommendation: adopt Lezer later as the presumptive technology for the syntax-highlighting/editor grammar** (§4.4), sharing the test corpus with the compiler's parser.
- **Peggy (#4):** active, simple, char-level, with the best single-error UX surveyed (caret rendering, expected lists, `format()`). Ranked #4 because its single-error model is upstream §2c's exact pain, and the multi-error path (#173's DIY pattern) would contaminate the grammar with error plumbing the diagnostics design (ticket #4) should own.
- **tree-sitter (#5):** the healthiest project here and the gold standard for editor tooling, ranked low for *this* use: no expected-token messages (open since 2019), untyped query-based access, and native/WASM distribution — reintroducing into a pure-TS npm CLI the binary-distribution pain the rewrite exists to remove. Revisit only if the editor/LSP scope is ever promoted from "possible later" to "built here."
- **JS combinator libraries (#6):** TS-friendly and dependency-light, but no library in the class has recovery; the named options are unmaintained (parsimmon), niche (parjs), or dormant (arcsecond, ts-parsec); `@effect/parser` does not exist. Choosing the class would rebuild upstream's architecture — with its documented failure mode — from scratch.
- **nearley (#7):** dormant since 2020; one thrown error per parse despite the nicest "expecting one of the following" text; untyped AST; no incremental. Earley's powers are irrelevant to `.ward`.

## 4. Handoff notes for the next tickets

### 4.1 For #3 (Choose the parser technology)
Ratify or overturn this recommendation. If ratified, the decision to record: *hand-written recursive descent + designed diagnostics core; chevrotain as the rejected-but-viable library alternative (keep its evaluation, §2.2, in case of reversal); Lezer reserved for the future editor grammar.* If overturned in favor of chevrotain, budget the token-model accommodation work (§2.2) explicitly in the spec.

### 4.2 For #4 (Design the error diagnostics experience)
The survey's design commitments for the core, each mapping to an upstream §2 flaw:

- **Positions:** store absolute offsets; compute line/column from a line-starts index at rendering time. Never accumulate deltas (fixes §2b).
- **Expected-sets:** track the furthest failure offset plus the set of expected-token descriptions across all alternatives; every terminal failure updates it; the resulting message is "expected one of: a, b, c — found X at line L, column C" (fixes §2c; the Parsec/Megaparsec technique).
- **Commit points:** keep upstream's hard-error/soft-failure distinction, but hard errors carry the real position (fixes §2a).
- **Recovery:** synchronize at `.ward`-shaped boundaries — top-level construct starts (`type`/`function`/`match`/option vars), `}`, `;`, and expression-level delimiters (`,` `)` `]`); collect diagnostics in one array; represent unrecovered regions as explicit hole nodes so downstream generation is never fed un-modeled garbage; any diagnostic ⇒ non-zero exit (map's CLI footgun fix).
- **Rendering UX references:** Peggy's `format()` caret output and nearley's caret snippet are good minimal models; Babel's `code`/`reasonCode` pairs are the model for machine-readable error codes. Upstream's exact-message error tests (`"symbol === not allowed."`, etc.) are the transcription seeds.

### 4.3 For #5 (Design the AST and module layout)
- Typed discriminated unions; every node carries `loc` spans; nodes keep raw spellings where the printer must reproduce them exactly (operators, identifiers, strings).
- Expressions as a submodule mirroring `ExprParser.hs`/`ExprPrinter.hs` (parse → typed Expr AST → canonical printer), preserving the printer quirks (upstream §3.5) per the deviation policy.
- The parser behind a pure `parse(source) → { ast, diagnostics }` (enables the parity oracle in vitest and keeps an LSP-shaped seam).
- Comments stay whitespace — no comment attachment needed (parity with upstream).

### 4.4 For the deviation ledger and the LSP-later note
- Char-level acceptance quirks (e.g. `3 . 14` as 3.14, `- 3.5`'s spaced unary minus) become deviation-ledger decisions *regardless of parser choice* — any technology must decide whether to preserve them.
- The future editor/LSP story: the compiler's hand parser stays the semantic authority; a `.ward` Lezer grammar can be authored later purely for highlighting/indentation (CodeMirror's model) and share the smoke-test corpus for coverage. Incremental parsing is not needed for LSP-grade diagnostics at `.ward` file sizes.

## 5. Sources

All accessed 2026-11-01. npm figures: `registry.npmjs.org` (versions, licenses, publish dates, engines, packaging) and `api.npmjs.org` downloads API (week 2026-10-23 → 2026-10-29). GitHub figures: GitHub REST API (stars, `pushed_at`, archived flags, open issue counts).

- Upstream Fireward analysis (this repo): [`docs/research/fireward-upstream-analysis.md`](./fireward-upstream-analysis.md)
- Peggy: [documentation](https://peggyjs.org/documentation.html); [repo](https://github.com/peggyjs/peggy); issue [#173 "Plans for error recovery?"](https://github.com/peggyjs/peggy/issues/173); [ts-pegjs](https://github.com/metadevpro/ts-pegjs)
- nearley: [parser docs](https://nearley.js.org/docs/parser); [lib/nearley.js](https://github.com/kach/nearley/blob/master/lib/nearley.js); [README](https://github.com/kach/nearley/blob/master/README.md); [repo](https://github.com/kach/nearley)
- Chevrotain: [fault tolerance tutorial](https://chevrotain.io/docs/tutorial/step4_fault_tolerance.html); [custom errors](https://chevrotain.io/docs/features/custom_errors.html); [position tracking](https://chevrotain.io/docs/features/position_tracking.html); [repo](https://github.com/Chevrotain/chevrotain); [package.json](https://unpkg.com/chevrotain@13.2.0/package.json)
- Lezer: [system guide](https://lezer.codemirror.net/docs/guide/); [`@lezer/lr` type definitions](https://unpkg.com/@lezer/lr@1.4.12/dist/index.d.ts); issue [#37 "How to get usable error messages?"](https://github.com/lezer-parser/lezer/issues/37) (repo archived; issue readable); self-hosted source: [code.haverbeke.berlin/lezer](https://code.haverbeke.berlin/lezer)
- tree-sitter: [docs book (docs/src in repo)](https://github.com/tree-sitter/tree-sitter/tree/master/docs/src) — [Introduction](https://raw.githubusercontent.com/tree-sitter/tree-sitter/master/docs/src/index.md), [Basic parsing](https://raw.githubusercontent.com/tree-sitter/tree-sitter/master/docs/src/using-parsers/2-basic-parsing.md), [Advanced parsing](https://raw.githubusercontent.com/tree-sitter/tree-sitter/master/docs/src/using-parsers/3-advanced-parsing.md), [Static node types](https://raw.githubusercontent.com/tree-sitter/tree-sitter/master/docs/src/using-parsers/6-static-node-types.md), [Writing the grammar](https://raw.githubusercontent.com/tree-sitter/tree-sitter/master/docs/src/creating-parsers/3-writing-the-grammar.md), [error corpus readme](https://github.com/tree-sitter/tree-sitter/blob/master/test/fixtures/error_corpus/readme.md); issue [#255 "Helpful parser error messages"](https://github.com/tree-sitter/tree-sitter/issues/255)
- Parser combinators: [parsimmon README ("CURRENTLY UNMAINTAINED")](https://github.com/jneen/parsimmon/blob/master/README.md); [arcsecond repo](https://github.com/francisrstokes/arcsecond); [parjs repo](https://github.com/GregRos/parjs); [ts-parsec README](https://github.com/microsoft/ts-parsec/blob/main/README.md); `@effect/parser` absence: registry.npmjs.org 404
- Hand-written precedents: [@babel/parser docs (`errorRecovery`, `locations`, `ranges`, error codes)](https://babeljs.io/docs/babel-parser); [Babel AST spec (Node/SourceLocation/Position)](https://github.com/babel/babel/blob/main/packages/babel-parser/ast/spec.md); [TypeScript's parser](https://github.com/microsoft/TypeScript/blob/main/src/compiler/parser.ts)
- ANTLR 4: [TypeScript target doc](https://github.com/antlr/antlr4/blob/dev/doc/typescript-target.md); [repo](https://github.com/antlr/antlr4)
