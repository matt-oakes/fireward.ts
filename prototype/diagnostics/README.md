# Diagnostics prototype (throwaway)

**Question:** what exactly does a broken `.ward` file look like to the user?

This is the concrete artifact for [ticket #4 — Design the error diagnostics experience](https://github.com/matt-oakes/fireward.ts/issues/4). It renders the same structured diagnostics through three different presentations so the shape can be judged before any of it is implemented.

## Run it

Open `index.html` directly (double-click), or serve the folder:

```sh
python3 -m http.server 4173
# then open http://127.0.0.1:4173/
```

No build, no dependencies. Flip variants with `←` / `→` or the floating bar. Pick cases with the buttons at the top. `?variant=A&case=many-errors` is shareable.

## What's in it

**Cases** (all drawn from the upstream analysis):

| Case | What it exercises |
|---|---|
| Missing `=` | expected/found after a type name |
| Forbidden `===` | banned expression token |
| Hand-written wrapper | leftover input / special-cased `service cloud.firestore` |
| Read+write on typed path | upstream bug #37 turned compile error |
| Typo deep in a type | nested inline type, enclosing-path context |
| Many errors + warning | multi-error recovery, source ordering, summary |
| Warnings only | warning tier, exit 0, output still written |
| Unicode caret alignment | code-point columns vs display-width carets |

**Variants:**

- **A — rustc frame.** `error[FW102]: …`, `┌─ file:line:col`, source line, caret + label, `= note/expected/help`, summary. The recommended default.
- **B — compact list.** Aligned `line:col severity code message`, one-line excerpt + caret, no help prose. CI-friendly.
- **C — narrative.** `✖ file didn't compile`, numbered prose, small code frame, help sentences. Friendliest, but needs a hand-written narrative per diagnostic.

The **diagnostic data** panel shows the structured contract behind every variant, including the JSON a future LSP or `--json` mode would carry.

## What to react to

- Which presentation should be the default, and are the others modes or dropped?
- Is a warning tier warranted, and which findings belong in it (`T[n]`, `const`, …)?
- Do we want stable `FW` codes?
- Should the read+write error fire on every `allow read, write`, or only on typed paths (where the bug exists)?
- On errors, should generated output be suppressed entirely?
- Do the message conventions (lowercase, backticks, `expected X, found Y`, `= help:`) feel right?

This prototype is throwaway. Once the design is pinned, it is captured on a `prototype/diagnostics` branch and linked from the ticket; only the validated decisions land in the spec.
