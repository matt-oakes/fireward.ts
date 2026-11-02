# Upstream Fireward analysis

Provenance: analysis of [bijoutrouvaille/fireward](https://github.com/bijoutrouvaille/fireward) at master `ac14c5fa21596a10a15ede30a7b7fb737a4aee8d` (npm `fireward` 2.0.19, the latest release, published 2021-10-20). Produced during the charting of the Fireward.ts rewrite map, 2026-11-01. The original is MIT (© Bijou Trouvaille); this document is an analysis, not a copy of its source.

A depth-1 clone for reference lives at `/private/var/folders/8p/ch2svqf5767_0k52975hr9mh0000gn/T/opencode/fireward-upstream` — re-run `git clone --depth 1 https://github.com/bijoutrouvaille/fireward <path>` if the temp directory has been wiped. Every file is also reachable at `https://raw.githubusercontent.com/bijoutrouvaille/fireward/master/<repo-relative-path>`. Below, `<clone>` = that path.

**Headline finding:** Fireward is **written in Haskell** (repo primary language: Haskell; topics: `haskell`, `parser-combinators`), compiled with Stack/GHC to a native binary, and distributed via npm as a JS shim that spawns a **prebuilt platform binary** (`fireward-osx` / `fireward-linux` / `fireward.exe`) downloaded from GitHub Releases. There is no JS/TS implementation anywhere. The parser is indeed a hand-written monadic parser combinator library (explicitly adapted from Hutton & Meijer's "Monadic Parsing in Haskell" and Hutton's "Thinking Functionally in Haskell"), ~180 hspec unit tests, plus a TS/Mocha e2e suite that shells out to the binary and runs generated rules against the Firestore emulator.

## 1. Project structure

```
<clone>/
├── fireward.cabal                 (2,089 B)  Cabal package def; version 2.0.19; lib + exe + test-suite; deps: base only (+ hspec/QuickCheck for tests)
├── stack.yaml / stack.yaml.lock  (2,276 / 449 B)  Stack build; resolver lts-13.27
├── Setup.hs                       (46 B)     boilerplate
├── makefile                       (1,646 B)  dev shortcuts (test, install, smoke-test, bench, e2e, release/publish)
├── Dockerfile                     (298 B)    haskell:8.6 image; ENTRYPOINT the fireward binary
├── readme.md                      (16,028 B) full docs (language spec, CLI, install, roadmap)
├── changelog.md                   (1,160 B)  only documents 1.6.0 breaking changes
├── SECURITY.md                    (619 B)    default GitHub template (irrelevant 5.1.x version table; added 2023)
├── LICENSE                        (1,062 B)  MIT
├── project.vim                     (75 B)     vim snippet
├── .gitignore                     (207 B)
├── .opensource/project.json       (149 B)
├── .travis.yml                    (2,141 B)  legacy CI (win/osx/linux) — superseded
├── .circleci/config.yml           (2,158 B)  legacy CI (win/mac/linux builds, npm publish from linux) — superseded
├── .github/workflows/main.yml     (3,474 B)  active CI: build 3 OSes on tag push → GH Release → npm publish
├── travis/getstack.sh             (1,074 B)  legacy helper
├── travis/buildfile.sh            (509 B)    legacy helper
├── app/
│   └── Main.hs                    (934 B)    CLI entry point: getOptions → generate(lang) → stdout/stderr
├── src/                           ← the compiler library (all Haskell)
│   ├── Parser.hs                  (6,317 B)  the hand-written monadic parser combinator *library* (Parser monad, positions, errors, combinators)
│   ├── Combinators.hs             (2,726 B)  derived combinators: var names, escaped chars, string literals, int/float, `_map` keyword mapping
│   ├── ExprParser.hs              (7,012 B)  expression grammar → Expr AST (operators, literals, lists, maps, paths, calls, indexing, ternary)
│   ├── ExprPrinter.hs             (1,680 B)  Expr AST → canonical rules-language string (used *inside the parser* to normalize expressions)
│   ├── RuleParser.hs              (11,827 B) the .ward file grammar → TopLevel AST (types, paths, functions, option vars, validations)
│   ├── RuleLang.hs                (1,826 B)  code-emission helpers (hasAll/hasAny/hasOnly, sizeLte/Gte/Between, function & path block printers)
│   ├── CodePrinter.hs             (1,890 B)  tiny State monad for emitting indented code (2-space levels)
│   ├── RuleGenerator.hs           (13,121 B) THE firestore.rules generator (is____X type-check functions, match/allow, boilerplate wrapper)
│   ├── RulePrinter.hs             (10,385 B) stale duplicate of the generator (module literally named `RuleGeneratorX`); NOT imported anywhere — dead code
│   ├── TSGenerator.hs             (4,721 B)  TypeScript types generator (+ hardcoded stdTypes preamble)
│   ├── LogicPrinter.hs            (1,091 B)  pretty-printer for boolean-expression trees; exposed & tested but unused in the pipeline
│   ├── Loc.hs                     (753 B)    source-location finder by diffing source vs. unparsed remainder; effectively dead
│   ├── Error.hs                   (126 B)    `data Error = Error (Maybe Loc) String`; effectively dead (generators return `Either String String`)
│   └── OptionParser.hs             (2,604 B)  CLI flags via System.Console.GetOpt
├── npm-bin/                       ← the npm distribution shim
│   ├── package.json               (694 B)    name fireward, version 2.0.19, bin: index.js, zero runtime deps
│   ├── package-lock.json           (72 B)
│   ├── index.js                    (585 B)    spawns the prebuilt per-OS binary with argv; propagates exit code
│   ├── publish.sh                  (444 B)    downloads release binaries, npm publish (from master only unless beta)
│   ├── dl-releases.sh              (720 B)    curl the 3 platform binaries from the GH release
│   └── .npmignore                  (48 B)
├── examples/
│   ├── simple.ward (169 B), complete.ward (1,500 B), const.ward (192 B), indent.ward (120 B),
│   ├── integ.ward (50 B), map.ward (86 B), array.ward (52 B), small.ward (73 B)
│   └── smoke-test.ward (74,882 B!) real-world rules corpus aggregated from OSS projects, with "// DONE uncomment" markers
├── test/                          ← hspec unit suite (180 its, see §5)
│   ├── Spec.hs                     (44 B)  `{-# OPTIONS_GHC -F -pgmF hspec-discover #-}`
│   ├── ParserSpec.hs               (4,465 B)  combinator library tests (~24 its)
│   ├── ExprParserSpec.hs           (6,121 B)  expression parser tests (~53 its)
│   ├── RuleParserSpec.hs          (13,710 B)  .ward grammar tests (~58 its)
│   ├── RuleGeneratorSpec.hs       (12,863 B)  rules generator golden tests (~27 its)
│   ├── TSGeneratorSpec.hs          (3,192 B)  TS generator golden tests (8 its)
│   ├── LocSpec.hs (1,019 B), LogicPrinterSpec.hs (955 B), RuleLangSpec.hs (463 B), OptionParserSpec.hs (314 B, placeholder)
│   └── fixtures/indent.ward (120 B) + fixtures/indent.rules (673 B)  golden input/output pair
└── integration/                   ← e2e suite (TS + Mocha + Firestore emulator)
    ├── package.json (696 B), package-lock.json (284,251 B), tsconfig.json (149 B), readme.md (760 B)
    ├── firebase.json (122 B)      emulator port 8981; rules: default.rules
    ├── default.rules (861 B)      STALE golden rules output from an older generator version (see §9)
    ├── index.ts (1 B)             placeholder
    ├── util/rules.ts (2,155 B)    shells out to the stack-built binary to compile wards → rules + TS; auto-regenerates wards/*.ts
    ├── util/emulator.ts (2,098 B) emulator bootstrap helpers (mostly commented out; emulators:exec is used)
    ├── wards/*.ward + *.ts        9 fixture pairs; the .ts files are committed generated output (golden TS snapshots)
    └── test/*.spec.ts             9 mocha specs (~64 its) using @firebase/rules-unit-testing
```

## 2. The parser — implementation and exactly where error handling falls short

### 2.1 What it is

`<clone>/src/Parser.hs` — a from-scratch monadic parser combinator library, ~200 lines. The header says it plainly:

```haskell
-- adapted from Monadic Parsing in Haskell
-- http://www.cs.nott.ac.uk/~pszgmh/pearl.pdf
-- and Thinking Functionally in Haskell

newtype Parser a = Parser (String -> Either ParserError (ParserSuccess a))

data Warning = Warning { warningText::String, warningLine::Int, warningCol::Int }
type ParserError = Maybe (String, Int, Int)
data ParserSuccess a = ParserSuccess
  { parserResult::a
  , unparsed::String
  , parserLine::Int
  , parserCol::Int
  , parserWarnings::[Warning]
  } -- (result, unparsed, line, col, required)
type ParserResult a = Either ParserError (ParserSuccess a)
```

There is **no lexer** — it's char-level (`getc`, `sat`, `char`, `string`, `symbol`, `token`, `grouped`, `manywith`, `somewith`, `enum`, `alt`, `whileNot`, `charIn`, `_const`, `space` which also eats `//` comments). The `Monad`/`Applicative`/`Alternative` instances are hand-rolled. Grammar layers: `Parser.hs` (primitives) → `Combinators.hs` (identifiers, strings, numbers) → `ExprParser.hs` (expressions) → `RuleParser.hs` (the .ward file: `parseRules = apply (many _topLevel) . trim`).

### 2.2 The error model — and its concrete flaws

**(a) Only two failure kinds, and `failWith` throws away the position.** `Left Nothing` means "this isn't the structure I'm looking for" (backtrack silently); `Left (Just (msg, line, col))` is a fatal, user-facing error:

```haskell
-- this low-level function represents a critical failure that
-- should produce error output to the user.
failure = Left . Just

-- this ends the compilation with an error message intended for the user
failWith :: String -> Parser a
failWith msg = Parser (\s->failure (msg, 0, 0))          -- position is always (0,0)!

guardWith msg True = return ()
guardWith msg False = failWith msg

require msg p = Parser q                                 -- also fails with (msg, 0, 0)
  where ...
        res (Left Nothing) = failure (msg, 0, 0)
```

**(b) Positions are relative offsets that get _added_ through `>>=`, not absolute source coordinates.** Look at the Monad instance:

```haskell
inner (Right (ParserSuccess
  { parserResult = y, unparsed = s'', parserLine = l'', parserCol = c'', ... }))
  l' c' w' = Right $ ParserSuccess
  { parserResult = y
  , unparsed = s''
  , parserLine = l' + l''
  , parserCol = if l'' > 0 then c'' else c' + c''      -- additive col hack
  , parserWarnings = w' ++ w'' }
```

`getc` yields line/col deltas of 1 per consumed char (`ifLineSep`), `return x` yields (0,0), and `failWith` yields (0,0). So the reported line/col is "sum of deltas along the success path that preceded the error" — it happens to approximate "characters consumed" in simple cases and is wrong or arbitrary in others (e.g. inside `<|>` chains, after backtracking, or when whitespace is consumed by `many space` whose result columns still accumulate only if composed via `>>=`). The unit tests bake in these arbitrary numbers: `_parse "type X {}"` must fail with `("missing `=` after type name", 0, 6)` — the `{` is actually at column 8. (`<clone>/test/RuleParserSpec.hs`)

**(c) `<|>` aborts all alternatives on the first hard error — no furthest-failure tracking, no expected-token sets.**

```haskell
instance Alternative Parser where
  empty = Parser (\s -> Left Nothing)
  p <|> q = Parser f where
    f s = let pick (Left Nothing) = apply q s
              pick ps@(Right x) = ps
              pick error = error            -- any Just-error poisons the whole chain
```

There is no accumulation of "expected X / Y / Z" like Parsec/Megaparsec, no notion of unexpected token, and no error recovery: the first `failWith` kills the whole compile. One error per file, ever.

**(d) The two user-visible error shapes are both bad.** From `<clone>/src/RuleGenerator.hs` (identical logic in `TSGenerator.hs`):

```haskell
q (Right (ParserSuccess { parserResult = tops, unparsed = unparsed, parserLine = l, parserCol = c, ... })) =
  if length unparsed > 0
     then Left ("Could not parse on\n  on " ++ printLoc l c)   -- note the doubled "on"
     else Right . finalize tops $ genTops tops
q (Left (Just (error, l, c))) = Left (error ++ "\n  on " ++ printLoc l c)
q (Left Nothing) = Left ("Unexpected parser error.")
```

with `printLoc l c = "line " ++ show (l+1) ++", column "++show (c+1)`. So the user gets one of:

- `"<message>\n  on line N, column M"` — one hardcoded English string, no source excerpt, no caret, no token shown, no list of what was expected;
- `Could not parse on\n  on line N, column M` — for any unrecognized leftover input (note the typo: "on\n on"). This is what you get for e.g. writing the Firestore boilerplate yourself, which the README says "is an error to do";
- `Unexpected parser error.` — when nothing matched at all. **No location whatsoever.**

**(e) Error "hints" are a blacklist, not a grammar.** `<clone>/src/ExprParser.hs`:

```haskell
baddies =
  altr [ symbol b >> failWith ("symbol " ++ b ++ " not allowed.")
         | b <- [ "#", "~", "===", "++", "--", "**" ] ]
```

So `===` gives `"symbol === not allowed. 0:4"` (test: `ex "3===4"` `shouldBe` `"symbol === not allowed. 0:4"`), but a stray `?` surfaces as whatever `require` message was nearest, e.g. `"could not parse right side of operator + 0:3"`, and anything else degenerates to "Unexpected parser error.".

**(f) Typos and ad-hoc message quality.** `"Validation expressiom missing body"` (RuleParser.hs), `"Specified language \""++lang++"\"not recognized."` (Main.hs — missing space), `"withBoilderplate"` (RulePrinter.hs), and `guardWith ( "Invalid validation methods found: " ++ show badMethods)` which leaks Haskell `show` formatting (`["foo"]`) into user messages. Positions printed inconsistently: the spec test helper formats errors as `msg ++ " " ++ show c ++ ":" ++ show l` — even the test author had to invent a format.

**(g) Dead error-handling infrastructure.** The `Warning` record and `parserWarnings` field are threaded through every parser result but **no code ever creates or reads a warning**. `Loc.hs` implements a different location strategy (diff `lines source` against `lines remainder` to find the offending line) and is imported by the generators but never called — an abandoned attempt at proper positions. `Error.hs`'s `Error (Maybe Loc) String` is likewise imported and unused; generators return `Either String String`.

**(h) No precedence table / wrong associativity — invisible only because output is a round-trip.** `binOrExpr` parses one operator then recurses right (`ExprBin op left <$> rightP op`), so all 14 binary ops (`|| && + - * / % == != > < >= <= is in .`) share equal precedence and right-associate; unary ops bind looser than the ternary (`unop`'s operand is a full `unit`, so `!a ? b : c` parses as `!(a ? b : c)`). **This does not corrupt output** because the AST is never evaluated — it is immediately re-printed by `ExprPrinter.printExpr` into a canonical string (see §4), which reproduces the original token order verbatim (just re-spaced). A rewrite that _evaluates_ or pretty-prints differently must replicate the canonical printer instead, or these latent bugs become real.

**Summary of what makes error handling poor:** single-error abort; positions that are additive deltas (frequently wrong, `failWith` always (0,0)); no recovery; no expected/unexpected token reporting; no source snippets; two degraded catch-all messages ("Unexpected parser error." with no location; "Could not parse on\n on line …"); hardcoded English messages with typos; unused warnings/Loc/Error machinery; and silent swallowing of CLI arg errors (§6).

## 3. The `.ward` language surface — exhaustive grammar

Sources: `<clone>/src/RuleParser.hs`, `<clone>/src/ExprParser.hs`, `<clone>/readme.md`, examples/ and integration/wards/ fixtures.

### 3.1 Top level (a file is `many _topLevel`, order free, all optional)

| Construct               | Syntax                                                           | Real example                                                                                                                                                                                                                                                                             |
| ----------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Option variable**     | `IDENT = ("string"                                               | digits) ;?`                                                                                                                                                                                                                                                                              | `rules_version = '2'` (`examples/complete.ward`, `integration/wards/paths.ward`). Any other option var is emitted verbatim into the rules preamble; `rules_version` is auto-added if absent. |
| **Type definition**     | `type IDENT = typeUnion ;?`                                      | `type Email = string`; `type Name = { first: string, last?: string }` (`examples/simple.ward`)                                                                                                                                                                                           |
| **Function definition** | `function IDENT(params) { (let IDENT = expr)* return? expr ;? }` | `function isLoggedInUser(userId) { let a = request.auth; return a!=null && a.uid == userId; }` (readme). Params comma-separated; `return` optional; body is exactly one expression; `let` bindings become `let x = …;` lines in output. One-liner form: `function q(a) { return 'qq' }`. |
| **Path (match) block**  | `match /? pathPart (/ pathPart)* (is typeUnion)? { pathBody* }`  | `match /users/{id} is User { … }`. Leading `/` optional; `is` clause optional; can be inline: `match /c/{x} is {test: string}`.                                                                                                                                                          |

### 3.2 Path parts (`RuleParser._pathParts`)

- **static**: `[A-Za-z0-9_$]` then `[A-Za-z0-9_$:-]*` — note `:` is legal: `match /collection:with:colon` and `match /x/x` (`examples/smoke-test.ward`, RuleParserSpec "parses regex").
- **variable**: `{name}` → `match /users/{userId}`
- **wildcard**: `{name=**}` → `match /stat/{var}/{wild=**}`; also `match /test1/{a=**} is X {}` (`examples/array.ward`).

### 3.3 Path body

- **allow directive**: `allow op (, op)* (: if? expr)? ;?` with `op ∈ {read, get, list, write, create, update, delete}`. Condition defaults to `true`. Examples: `allow read: true;`, `allow create, update: request.auth!=null;`, `allow read` (bare — permits), `allow write;`. Readme explicitly warns combining read+write on one directive is "possible but dangerous" (and is bug #37, see §8).
- **nested match block**: recursive (`match /hello/{pretty}/{world=**} is Rough { }` — RuleParserSpec).
- **function definition** inside a path body (emitted inside the match block).

### 3.4 Type expressions

```
typeUnion   := typeref ("|" typeref)+                      ; unions, ≥1
typeref     := listref | grouped | atom
grouped     := "(" typeunion ")"                           ; e.g. (string | float)[]
listref     := (grouped | atom) "[" "]"                    ; T[] — unvalidated list
            | (grouped | atom) "[" nat "]"                 ; legacy T[n], 1 ≤ n ≤ 12, desugars to n-tuple (deprecated)
atom        := literal | IDENT | inlinetypedef | tuple
tuple       := "[" typeref "?"? ("," typeref "?"?)* "]"    ; ≥1 element; "?" = optional element
inlinetypedef := "{" field* validation* "}"                ; nested arbitrarily deep
literal     := "true" | "false" | string | [-] number      ; 'me' | "you" | 123 | 2.5
field       := "readonly"? (IDENT | STRING) "?"? ":" "const"? typeUnion
validation  := "allow" wmethod ("," wmethod)* ":" "if"? expr   ; wmethod ∈ {create, update, delete, write}
```

- **Primitives** (RuleGenerator's list): `list string bool timestamp null int float map any latlng`. **`number` is banned**: `"type 'number' is disallowed to avoid a common source of confusion"` (changelog 1.6.0 breaking change).
- **Field names**: bare identifiers, or **quoted strings** for Unicode/odd names — `"ハロー・ワールド": string`, `"abc": { readonly "..-": { "]": float } }` (`integration/wards/primitiveTypes.ward`). Quoted names are validated: no `/`, not all-dots, not `__*__`.
- **`?` optional fields**: `age?: int` — distinct from `null` (readme note).
- **`readonly`** (new) / **`const`** (legacy) — write-once; now also works on nested objects via Firestore `MapDiff` (`data.diff(prev).changedKeys().size() == 0`).
- **Validations**: at the _end_ of any (inline) type def, using implicit `data` (incoming) and `prev` (stored) for that type; `write` = create+update+delete shorthand; multiple validations AND-combine. Real example (`integration/wards/validations.ward`):

```
type Pilot = {
  experience: float
  name: string
  allow create, update: if data.name != 'Otto' && data.experience > 3 && (prev==null || prev.experience <= data.experience)
  allow delete: data.name != 'Capt. Clarence Oveur'
}
```

Real complex type (readme "Complete Example" = `examples/complete.ward`): inline nested objects, optional `age?: int`, union `contact: Phone | Email`, `readonly uid: string`, literal union `smorgasBoard: "hi" | "bye" | true | 123`, `friends: string[]`, 4-tuple `flags: [string, 'new' | 'verified', string | int, string?]`, `permissions: map`, `irrelevantType: any`, `location: latlng`, quoted Unicode field, three `allow` validations.

### 3.5 Expression language (allow conditions, validations, function bodies) — `ExprParser.hs`

- **Literals**: ints `123`; floats `123.3` (also negative via unary); strings in `'…'` or `"…"` with `\' \" \\` escapes (`"abc;\""`, `'hello \'world'`); `true`/`false`; `null`; **list literals** `[1, 2, 3]`, `[]`, `['a', 'b']`; **map literals** `{"a": 3}` or `{a: 3}` (raw keys auto-quoted on print).
- **Variables**: dotted identifiers — `request.auth.uid`, `resource.data`, `data`, `prev`, path vars (`userId`, `id`, `database`).
- **Unary**: `-`, `+`, `!` (`!3 || 4`, `+3 + +4`).
- **Binary**: `|| && + - * / % == != > < >= <=` plus **`is`** and **`in`** keyword operators, and `.` for member access on non-variable primaries (`data().keys()`, `request.resource.data.users[request.auth.uid]`).
- **Ternary**: `a ? b : c`, nested (`a ? b ? c : d : e`).
- **Indexing / ranges**: `x[4]`, `a.b.c(hello)[a.b || !c.d + 5]`, `[1,2,3][1]`, range `x[4:7]`, `x[f(a.b):g(p(n + 7))]`.
- **Function/method calls**: any (dotted) name, arbitrary args — `exists(/test/$(a)/$(b())/$(b(a)))`, `get(/databases/$(database)/documents/users/$(request.auth.uid)).data.admin == true`, `name.matches('test')`, `x.matches('^he..o')`, `data().keys().hasAll(['a', 'b', 'c'])`, `request.resource.data.size() == 2`, `.length()`-style calls are just generic calls (there is no built-in function table — calls are passed through verbatim). Args can themselves be full expressions or **path literals**.
- **Path literals**: `/docs/$(abc)/123` — literal segments `[A-Za-z0-9_-]+` interleaved with `$(expr)` interpolations, e.g. `exists(/databases/$(database)/documents/$(x)/$(q(x)))` (`integration/wards/paths.ward`). Parens around the path are accepted but not required (code comment: _"Do not enforce parens; let firebase complain"_).
- **Comments**: `//` line comments only (no block comments), anywhere whitespace is allowed (handled inside the `space` combinator).
- **Forbidden tokens**: `# ~ === ++ -- **` → explicit "symbol X not allowed." errors.
- **Statements**: a trailing `;` after an expression is consumed; `;` inside strings is fine (`x=="123;"`).
- **Not supported** (roadmap/README): file imports, type intersections, generic types, multi-expression function bodies, `get`/`list`-only conditions inside _type validations_ (write methods only there), hand-written `service cloud.firestore` wrapper.

**Canonicalization warning for a rewrite:** every expression is parsed and re-printed by `ExprPrinter` (`1<3 && true` → `1 < 3 && true`; `{ a: 3 }` → `{ "a": 3 }`; `x[4 : 7]` → `x[4:7]`; `.`-chained calls printed without spaces). The AST is stored _as strings_ in `FuncDef`, `PathDirective`, and `ValidationExpr`. Byte-identical output requires replicating this printer exactly.

## 4. Outputs and how the generators work

### 4.1 Firestore rules — `<clone>/src/RuleGenerator.hs`

`generate :: Bool -> String -> Either String String` (`wrap` is `True` from the CLI). Pipeline: `parseRules` → error out on leftover input → else emit each `TopLevel` via a `CodePrinter` state monad (2-space indent levels, `<clone>/src/CodePrinter.hs`), then wrap:

```
rules_version = '2';            ← auto-added unless user provided it
<other option vars verbatim>
service cloud.firestore {
  match /databases/{database}/documents {
    …body…
  }
}
```

Emission rules:

- `type X = …` → **`function is____X(data, prev) { return …; }`** — the odd `is____` prefix is deliberate namespace-avoidance (roadmap item "Namespace validation functions … Done: now: `is____X`"). Body is an `||`-chain over the type union, each branch being recursive `refCheck`/`defCheck`/`fieldCheck` code:
  - object checks: `data.keys().hasAll([<required>])` + `data.keys().hasOnly([<all>])`;
  - primitive checks: `data['a'] is string`; `float` → `(x is float || x is int)`; `null` → `x == null`; `any` → `true`; `latlng`/`timestamp`/`list`/`map`/`bool` → `x is T`;
  - user-type refs → `is____A(data['a'], prev!=null && 'a' in prev ? prev['a'] : null)`;
  - literal types → `data['a'] == 'me'`;
  - optional fields → `(!data.keys().hasAny(['b']) || <check>)`;
  - unions → parenthesized `||` chains;
  - **readonly/const** → `(!(prev!=null && 'a' in prev) || data['a']==prev['a'] || prev['a'] is map && data['a'] is map && data['a'].diff(prev['a']).changedKeys().size() == 0)`;
  - tuples → `data['y'] is list && data['y'].size() <= N && data['y'].size() >= M` plus per-index existence/type checks;
  - type validations → per-method `(request.method != 'create' || ( <expr> ))` terms ANDed in front of the key checks.
- `match … is T { … }` → emits a nested `function is______PathType(data, prev)` and **augments every write/create/update `allow`** with `is______PathType(request.resource.data, resource==null ? null : resource.data) && (cond)`; if the path has a type and an **empty** body, it auto-adds `allow write: if is______PathType(...)`. A non-empty body with no write directive is left unchanged. Read-only directives pass through untouched.
- `function f(a,b) { let z = …; return …; }` → re-printed with normalized spacing; nested match blocks re-indent recursively.
- Directives print as `allow read, write: if <cond>;`.

Golden example (`<clone>/test/fixtures/indent.ward` → `<clone>/test/fixtures/indent.rules`):

```
function is____X(data, prev) {
  return data is int
  || data is string
  || data.keys().hasAll(['a', 'b'])
  && data.keys().hasOnly(['a', 'b'])
  && data['a'] is string
  && (
    data['b'].keys().hasAll(['aa', 'bb'])
    && data['b'].keys().hasOnly(['aa', 'bb'])
    && (
      data['b']['aa'] is int
      || data['b']['aa'] is string
    )
    …
```

### 4.2 TypeScript — `<clone>/src/TSGenerator.hs`

Emits a **hardcoded preamble** (`stdTypes`, prerendered template text in every output):

```ts
export type WardFieldValue = { isEqual: (other: WardFieldValue) => boolean };
export type WardTimestamp = {seconds: number, nanoseconds: number, toDate: ()=>Date, …};
export function isTimestamp(v: any): v is WardTimestamp { … };
export type WardGeoPoint = { latitude: number, longitude: number, … }
export function isGeoPoint(v: any): v is WardGeoPoint { … };
export type FirewardOutput = { timestamp: WardTimestamp|null; number: number; };
export type FirewardInput = { timestamp: WardTimestamp|Date|WardFieldValue; number: number|WardFieldValue; };
export type FirewardTypes = FirewardInput | FirewardOutput;
```

then, **only for `type` declarations** (functions/matches/option vars are ignored):

```ts
export type Name<Types extends FirewardTypes = FirewardTypes> = { first: string; last?: string };
```

Mapping (`natives` table): `int`/`float` → `Types['number']` (the IO-generics feature), `timestamp` → `Types['timestamp']`, `latlng` → `WardGeoPoint`, `bool` → `boolean`, `map` → `Record<string, unknown>`, `null` → `null`, `any` → `any`, `string` → `string`; user type names → `Name<Types>`; `T[]` → `T[]`; tuple → `[A, B?]` (optional elements via `?` or `(A|B)?`); grouped → `(A | B)`; literals preserved. Full real samples: `<clone>/integration/wards/simple.ts`, `<clone>/integration/wards/primitiveTypes.ts`, `<clone>/integration/wards/arraysAndTuples.ts` (see quoted content above for tuple output).

Errors: parse error → `Left (msg ++ "\n  on line L, column C")`; leftover input → `Left ("Unexpected input on line L, column C")`; `Left Nothing` → `"Unexpected parser error."`.

### 4.3 Dead/vestigial generator code

`<clone>/src/RulePrinter.hs` (module `RuleGeneratorX`) is an **older copy of the rule generator** — it emits `isName`/`isUser`/`is__PathType` naming and `data.size() >= n && <= m` bounds checks, exactly matching the stale `<clone>/integration/default.rules`. Nothing imports it. `LogicPrinter.hs` (smart boolean-expression pretty printer with `&&`/`||` grouping) is exposed and unit-tested but unused by the active generators. This matters for a rewrite: the _active_ behavior is `RuleGenerator.hs` + `TSGenerator.hs` only.

## 5. Testing

### 5.1 Unit suite (Haskell, hspec + QuickCheck, run via `stack test` / `make test`)

Driver: `<clone>/test/Spec.hs` = `{-# OPTIONS_GHC -F -pgmF hspec-discover #-}`. Files & approximate `it` counts (all verified against fetched source):

| File                        | ~its     | What it asserts                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test/ParserSpec.hs`        | 24       | combinator primitives: getc/sat/char/digit/`<                                                                                                                                                                                                                                                                                                                     | >`/some/many/optional'/token/symbol/grouped/whileNot/charIn/enum/somewith/`require` failure semantics & positions |
| `test/ExprParserSpec.hs`    | 53       | every expression form; round-trips `parse→printExpr` and compares **exact strings** (`"1                                                                                                                                                                                                                                                                          |                                                                                                                   | 2 && 3"`, `"hello.map({ \"a\": { \"bac\": a.b.c() } })[123:123]"`); error cases assert exact message+position (`"symbol === not allowed. 0:4"`, `"list missing closing bracket `]` 0:12"`) |
| `test/RuleParserSpec.hs`    | 58       | full .ward grammar: types/fields/paths/functions/opts; **AST equality** on parsed records; error cases assert exact `(message, line, col)` triples; escape/regex/semicolon edge cases                                                                                                                                                                             |
| `test/RuleGeneratorSpec.hs` | 27       | **golden exact-output tests**: full generated rules text incl. every newline/indent (`g "match /x {}"` `shouldBe` `r "match /x {\n  \n}"`); readonly/const, tuples, literals, validations, wrapper; a fixture golden pair (`test/fixtures/indent.ward` vs `test/fixtures/indent.rules`); plus a smoke test that `examples/smoke-test.ward` compiles without error |
| `test/TSGeneratorSpec.hs`   | 8        | exact generated TS strings incl. the stdTypes preamble; comments-eating; tuple/grouped/generic mappings                                                                                                                                                                                                                                                           |
| `test/LocSpec.hs`           | 6        | the (unused) Loc diffing logic                                                                                                                                                                                                                                                                                                                                    |
| `test/LogicPrinterSpec.hs`  | 2        | the (unused) logic pretty printer                                                                                                                                                                                                                                                                                                                                 |
| `test/RuleLangSpec.hs`      | 1        | one CodePrinter indentation check                                                                                                                                                                                                                                                                                                                                 |
| `test/OptionParserSpec.hs`  | 1        | placeholder (`1 \`shouldBe\` 1`)                                                                                                                                                                                                                                                                                                                                  |
| **Total**                   | **~180** |                                                                                                                                                                                                                                                                                                                                                                   |

### 5.2 Integration / e2e suite (`<clone>/integration/`, TypeScript + Mocha + Firestore emulator)

- 9 specs: `arraysAndTuples.spec.ts` (6 its), `const.spec.ts` (14), `expressions.spec.ts` (7), `logic.spec.ts` (5), `optionalTypes.spec.ts` (7), `paths.spec.ts` (3), `primitiveTypes.spec.ts` (12), `simple.spec.ts` (4), `validations.spec.ts` (6) — **~64 its total**.
- Mechanism (`integration/util/rules.ts`): shell out to the **stack-built binary** (`stack path --dist-dir` + `/build/fireward/fireward`) with `-i wards/<name>.ward` and `-l typescript`; regenerate & write `wards/<name>.ts` if changed (so the committed `wards/*.ts` are effectively **golden snapshots of the TS generator**); return the rules string. Specs then `firebaseTesting.initializeTestEnvironment({projectId, firestore: {rules}})` and assert `assertSucceeds` / `assertFails` on real Firestore reads/writes, constructing document payloads **typed by the generated TS types** (so the TS output is compile-checked too). Run via `firebase emulators:exec "ts-mocha 'test/**/*.spec.ts' …"`.
- What they assert: _behavior_ (allow/deny), not exact rule text. Covers: optional fields, extra-property rejection, const/readonly semantics (incl. maps and optional-absent), tuple length bounds, literal-type enforcement, `any`, timestamps/GeoPoint round-trips, quoted/Unicode keys, `exists()` paths with `$(...)` interpolation, `let`-binding functions, type validations with `data`/`prev`, missing-method defaults.

### 5.3 Reuse for a TypeScript rewrite — direct answer

- The **e2e suite is already JS/TS and is reusable nearly as-is**. The only hard-wired coupling is `execPath` in `integration/util/rules.ts` (points at the stack dist binary) — point it at the new binary/package. Assertions are behavioral (`assertSucceeds/assertFails`), so they validate _equivalent_ output, not byte-identical rules. Caveat: pinned old deps (`@firebase/rules-unit-testing@2.0.1`, `firebase@9.1.3`, `firebase-tools@9.20.0`, `mocha@^6`, `ts-mocha@8`, `typescript@^3.7.0-beta`) — the 10 open dependabot PRs are all bumps against this lockfile.
- The **unit suite is Haskell, not JS** — it cannot run as-is, but it is almost entirely _golden-string tests_: each `it` is mechanically translatable to `expect(compile(input)).toBe(expected)` (or `.toEqual(ast)` for the parser specs). The expected strings (including exact indentation) are inline in `RuleGeneratorSpec.hs`/`TSGeneratorSpec.hs`, and `integration/wards/*.ts` + `test/fixtures/indent.rules` are ready-made snapshot fixtures. Porting cost is transcription, not redesign — but note the tests encode the **canonical expression printer** (`1 < 3 && true`) and the quirky `is____X` naming, so "equivalent output" decisions (keep or break byte-compatibility) must be made up front.

## 6. CLI

From `<clone>/src/OptionParser.hs` + `app/Main.hs` + readme:

```
fireward
  -i FILE      --input=FILE                          Input fireward file instead of stdin
  -o FILE      --output=FILE                         Output file instead of stdout
  -s STRING    --string=STRING                       Input string
  -l language  --lang=language, --language=language  Output language. One of: rules, typescript (or ts).
  -V           --version                             Print version
  -h           --help                                Show help
```

- **Defaults**: input = **stdin**; output = **stdout**; `--lang` = **`rules`**. `typescript`/`ts` for TS. Typical: `fireward -i myrules.ward > firestore.rules`; `fireward -i myrules.ward --lang=typescript > MyTypings.ts`. Docker: `cat definitions.ward | docker run --rm -i -a stdout -a stdin bijoutrouvaille/fireward > generated.rules`.
- **Config files**: none. No `fireward.json`/`.firewardrc` of any kind; everything is flags.
- **Exit codes**: `-h` and `-V` call `exitWith ExitSuccess` (0). **Compilation/parse errors do NOT set a non-zero exit code** — `Main.hs`'s `out` just does `hPutStrLn stderr e` and the program ends normally (exit 0). This is a real footgun for build pipelines.
- **Quirks**: `-h` prints usage to **stderr**; `getOpt` errors (unknown flags) are computed in `getOptions` but **discarded by `Main.hs`** — unknown flags are silently ignored (the README's Docker example `fireward -c "--lang=typescript"` only works because of this bug: `-c` is swallowed and `--lang=typescript` still parses). `optVerbose` exists in `Options` but no flag sets it. Unknown language → `"Specified language \"x\"not recognized."` to stderr (exit 0). Version comes from cabal (`Paths_fireward`, 2.0.19). The npm wrapper (`npm-bin/index.js`) spawns the platform binary and propagates its exit code — same 0-on-error behavior.

## 7. Dependencies & tooling

- **Core**: Haskell 2010, built with Stack (`resolver lts-13.27`, GHC ~8.6; GH Actions used GHC 8.8.4 + stack 2.3.1; Dockerfile uses `haskell:8.6`). Library `build-depends:` is **`base >= 4.7 && < 5` only** — zero external Haskell dependencies (GetOpt/Read are in base). Test suite adds `hspec` + `QuickCheck`. (`<clone>/fireward.cabal`)
- **npm package** (`npm-bin/package.json`): zero runtime dependencies; `bin: index.js` spawning prebuilt binaries; **35 published versions**; latest tarball has 6 files, unpacked ~8.9 MB (the binaries). Published with Node 10 (`_nodeVersion: 10.24.1`); the JS shim itself runs on any modern Node. The wrapper throws `Platform not supported.` for non-(darwin/linux-x64/win-x64) platforms.
- **Integration deps**: `@firebase/rules-unit-testing@2.0.1`, `firebase@9.1.3`, `firebase-tools@9.20.0`, `mocha@^6.2.1`, `ts-mocha@8.0.0`, `ts-node@10.3.0`, `typescript@^3.7.0-beta`, `chai@^4.2.0` (node 14 for e2e per commit message).
- **Build/release tooling**: makefile (`make test` = `stack test --file-watch`, `make smoke-test`, `make bench` = hyperfine, `make e2e`, release/publish targets); Travis and CircleCI configs are legacy; active release is `.github/workflows/main.yml`: on semver tag push, build on windows/ubuntu/macos, create GH Release with the 3 binaries, then npm-publish the shim with binaries curl'd from the release.

## 8. Project status

- **Repo**: `bijoutrouvaille/fireward` — **not archived** (issues/PRs/discussions enabled), MIT, 235 stars, 3 forks, 4 subscribers. Created 2019-04-09.
- **Last commit**: 2023-04-10, "Create SECURITY.md" (GitHub web UI — boilerplate; not code). Last _code_ commits: 2021-10-20/21 ("upgrade e2e tests to node 14 + latest firebase", "mark io types complete in roadmap"). `pushed_at: 2023-04-10`.
- **Releases**: latest **2.0.19** (2021-10-20); prior 2.0.15–2.0.18 were release-workflow fixes; 2.0.0 betas Oct 2020 introduced IO generics; 1.6.0 (Aug 2020) introduced ternary ops, `readonly`, quoted props, rules-v2 requirement, `number` ban.
- **npm** (registry API): latest **2.0.19**, published **2021-10-20** (~5 years ago), **35 versions**, weekly downloads **~154–179** (npm page: 154; API last-week: 179), 0 dependencies, 1 dependent. Name `fireward`, bin `index.js`.
- **Open issues (7)** — none triaged in years:
  - **#37** "Setting read and write requests on the same line causes errors" — combining read+write in one `allow` with a path type generates `allow read, list, create: if is______PathType(request.resource.data, …)` → `resource is undefined` on reads. Maintainer's stated plan (Feb 2021): "throw a compile error for read and write operations on the same allow directive." Labeled duplicate (of #23). **This is a real semantic bug in the current generator logic** (`augmentWithType` in RuleGenerator.hs).
  - #36 "Limits on values" (enhancement), #32 "Idea: Dart/Flutter model generator", #29 project-showcase thread, **#28 "Typescript 'timestamp' fields include null type"** (24 comments, most-trafficked), #25 "Adding FirebaseFirestoreTypes.FieldValue to number types", #24 "Type safe clients with document references".
- **Open PRs (10)**: all dependabot dependency bumps in `/integration` (json5, flat/mocha, express, qs, vm2, minimist, ws, color-string, glob-parent, lodash) — untouched since 2021–2023.
- **README claims vs. reality**: "The repository has a committed maintainer, and bugs are fixed quickly" — the project has been dormant since Oct 2021 (SECURITY.md template in 2023 is the only later activity). Roadmap unchecked items: Generic types, Importing files, Type intersections (the npm-published 2.0.19 readme additionally still lists IO-types as unchecked — it landed right at the end).

## 9. Anything else notable

- `examples/smoke-test.ward` (74 KB) is a compatibility corpus: real-world rules lifted from OSS projects (sage-team-cheezit, doocrate, noxbox, hirelings, biblo, racerunner, blockframes) with `// DONE uncomment` markers; used by `make smoke-test` (parse-only) and a unit test asserting it compiles without error. Great extra fixture source for a rewrite.
- **Stale golden file**: `<clone>/integration/default.rules` is output from an _older_ generator (`isName`/`isUser`/`is__PathType`, `data.size()` bounds) — it does not match current output; don't use it as a target.
- **Architecture quirk that matters for reimplementation**: expressions never live in the final AST as trees — `RuleParser` calls `ExprParser.expr` then immediately `ExprPrinter.printExpr`, storing canonical strings (`FuncDef.body`, `PathDirective` condition, `ValidationExpr` body are all `String`). So "the compiler" for conditions is really parse→normalize→re-print.
- **Naming weirdness to preserve or deliberately change**: type-check functions are `is____X` (four underscores) and path-local ones `is______PathType` (six — `is____` + `__PathType`); tests and e2e wards encode these names.
- **Float parsing accepts `- 3.5`** (whitespace after unary minus) — `optional space` inside `_float`/`num`; symbol-based `.` even allows `3 . 14` as 3.14.
- Docs: readme.md is the only real documentation (Google Group linked for discussion: groups.google.com/forum/#!forum/fireward); `changelog.md` documents only 1.6.0; `<clone>/integration/readme.md` describes how to write new e2e fixtures.
- Odds and ends: `fireward.cabal` homepage points at the wrong URL (`github.com/trouvaille/fireward`); `.opensource/project.json` (Google OSS metadata); `project.vim`; `.gitignore` hides built binaries in npm-bin.
- **License**: MIT, © 2017–2020 Bijou Trouvaille — clean for a rewrite that reimplements rather than copies, though the golden tests/grammar are themselves derived from the repo.

## Most useful files to cite for the rewrite

- Grammar: `<clone>/src/RuleParser.hs`, `<clone>/src/ExprParser.hs`
- Canonical output rules: `<clone>/src/ExprPrinter.hs`, `<clone>/src/RuleGenerator.hs`, `<clone>/src/TSGenerator.hs`
- Golden targets: `<clone>/test/RuleGeneratorSpec.hs`, `<clone>/test/TSGeneratorSpec.hs`, `<clone>/test/fixtures/indent.rules`, `<clone>/integration/wards/*.ts`
- Language docs: `<clone>/readme.md`
- Behavioral suite to reuse: `<clone>/integration/` (patch `integration/util/rules.ts` `execPath`)
