# End-to-end parity suite

The e2e suite is the behavioural half of the parity oracle: it compiles each
`.ward` fixture through the public `compile` API, loads the generated rules
into the Firestore emulator, and asserts with `assertSucceeds` / `assertFails`
that the rules allow and deny the same operations as upstream Fireward.

## Upstream provenance

- Repository: [bijoutrouvaille/fireward](https://github.com/bijoutrouvaille/fireward)
- Commit: [`ac14c5fa21596a10a15ede30a7b7fb737a4aee8d`](https://github.com/bijoutrouvaille/fireward/tree/ac14c5fa21596a10a15ede30a7b7fb737a4aee8d)
- Upstream suite: `integration/` (TypeScript + Mocha + `ts-mocha` + chai)
- Licence: MIT, © 2017–2020 Bijou Trouvaille; the full notice is in
  [`test/parity/README.md`](../parity/README.md)

The nine `.ward` files and the nine generated `.ts` snapshots in `wards/` were
copied unedited from `integration/wards/`. They are both the e2e inputs and the
TypeScript golden snapshots for the parity TS suite (ticket #16). The fixture
manifest and integrity check live in `test/parity/`.

## Layout

| Path                        | Purpose                                                                      |
| --------------------------- | ---------------------------------------------------------------------------- |
| `test/e2e/test/*.spec.ts`   | Nine behavioural specs ported from upstream, plus the smoke/harness spec     |
| `test/e2e/util/rules.ts`    | Compiles a `.ward` fixture through `compile`; renders diagnostics on failure |
| `test/e2e/util/emulator.ts` | Initializes a rules test environment for one fixture                         |
| `test/e2e/wards/*.ward`     | Vendored upstream fixtures; never edited                                     |
| `test/e2e/wards/*.ts`       | Committed upstream TypeScript snapshots; used as the e2e type imports        |
| `test/e2e/firebase.json`    | Firestore emulator config (port 8981, matching upstream)                     |
| `test/e2e/firestore.rules`  | Minimal deny-all rules file required by the emulator config                  |
| `test/e2e/vitest.config.ts` | Separate vitest project; the root unit/parity projects ignore it             |

## Running

```sh
pnpm test:e2e
```

This runs:

```sh
firebase emulators:exec --only firestore --project demo-fireward \
  --config test/e2e/firebase.json \
  "vitest run --config test/e2e/vitest.config.ts"
```

`firebase emulators:exec` sets `FIRESTORE_EMULATOR_HOST`; the rules unit
testing library discovers the emulator from that variable. `pnpm test` does
not run e2e because it needs a Java runtime and the emulator.

The Firestore emulator requires Java 21 or newer (CI uses Temurin 21). The
pinned `firebase-tools` 15.x refuses to start on Java 17.

### Dependency pinning

`@firebase/rules-unit-testing` is pinned to **5.0.2** with **firebase 12.19.0**
and **firebase-tools 15.34.2**. Rules-unit-testing 6.x requires Node ≥24.12
and firebase 13, which would break the Node 22 leg of the CI matrix; 5.x is
the current line that supports Node 22 and firebase 12. All three are exact
versions in `package.json` and pinned in `pnpm-lock.yaml`.

## Harness adaptation

Upstream's runner and compiler coupling are not reusable. The rewrite keeps
the behavioural assertions and changes the plumbing:

| Concern      | Upstream                                              | Fireward.ts                                                                                                              |
| ------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Dependencies | `firebase` 9.1.3, `firebase-tools` 9.20.0, Mocha 6    | Current `@firebase/rules-unit-testing`, `firebase`, `firebase-tools`, `vitest`, `typescript`; pinned in `pnpm-lock.yaml` |
| Compiler     | `util/rules.ts` spawns the Stack-built Haskell binary | `test/e2e/util/rules.ts` calls the public `compile` API                                                                  |
| Test runner  | Mocha + `ts-mocha` + chai                             | vitest                                                                                                                   |
| Rules input  | `-i wards/<name>.ward` via the binary                 | `compile(source, { language: "rules" })`                                                                                 |
| Types input  | `-l typescript` via the binary                        | Committed `wards/*.ts` snapshots until the TS generator lands (ticket #16)                                               |
| Assertions   | `assertSucceeds` / `assertFails`                      | Unchanged; behavioural, not exact rule text                                                                              |
| Command      | `firebase emulators:exec "ts-mocha …"`                | `pnpm test:e2e`                                                                                                          |

The nine specs (`arraysAndTuples`, `const`, `expressions`, `logic`,
`optionalTypes`, `paths`, `primitiveTypes`, `simple`, `validations`) cover
64 assertions. `test/e2e/test/smoke.spec.ts` adds the smoke-corpus and harness
checks. The generated TypeScript types compile-check the payloads the specs
write, so the TypeScript snapshots are exercised as well as the rules
generator.

### Porting notes

- `before` becomes `beforeAll`; every spec calls `testEnv.cleanup()` in
  `afterAll` and awaits `testEnv.clearFirestore()` in `afterEach`.
- chai's `expect(...).eql(...)` becomes vitest's `toEqual`.
- `primitiveTypes.spec.ts` casts the modern `GeoPoint` to the committed
  snapshot's `WardGeoPoint` at the type boundary. The runtime object still
  satisfies `isGeoPoint`; only the refreshed Firebase type gained a `type`
  field in `toJSON()`.
- No upstream assertion is skipped or weakened. The specs use the same
  collections, payloads, and success/failure expectations.

## FW203 fixture adaptation (D25)

`wards/arraysAndTuples.ward` has four typed paths with
`allow read, write: true`. The rewrite rejects that directive with FW203
(D14), so the vendored fixture no longer compiles as-is. The fixture must stay
byte-for-byte identical to upstream, so `util/rules.ts` compiles a derived
source for this one file: each directive is split into `allow read: true;` and
`allow write: true;`.

- The write directive keeps the generated `is______PathType` check, so the
  write behaviour the upstream suite exercises is unchanged.
- The read directive is untyped; the upstream suite does not read these paths.
- The adaptation is scoped to `arraysAndTuples` and guarded by a
  replacement-count check, so fixture drift fails loudly.
- `test/e2e/test/smoke.spec.ts` pins both sides: the vendored fixture still
  produces exactly four FW203 errors, and the derived source compiles.

See [D25 in the deviation ledger](../../docs/deviations.md#d25--e2e-adaptation-for-the-arraysandtuples-fixture).

## Smoke corpus

`test/e2e/test/smoke.spec.ts` compiles
`test/parity/fixtures/upstream/smoke-test.ward` (74,882 bytes) to rules and
TypeScript with zero diagnostics. It asserts the wrapper/preamble is present,
not a full TypeScript golden; the TS output is preamble plus blank lines.

## Rules for porting

- Keep upstream semantics: the default is to port every assertion unchanged.
- Any skipped test or changed assertion needs an entry in
  [`docs/deviations.md`](../../docs/deviations.md).
- Keep the fixtures unedited. If generated output changes intentionally,
  regenerate the `wards/*.ts` snapshots and record a deviation if the change is
  observable.
- Do not use `integration/default.rules`; it is stale output from an older
  generator.
