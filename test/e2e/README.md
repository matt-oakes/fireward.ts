# End-to-end parity suite

The e2e suite is the behavioural half of the parity oracle: it compiles each
`.ward` fixture, loads the generated rules into the Firestore emulator, and
asserts with `assertSucceeds` / `assertFails` that the rules allow and deny the
same operations as upstream Fireward.

This directory currently holds the vendored fixtures. The harness and the nine
behavioural specs land in a later slice, adapted as described below.

## Upstream provenance

- Repository: [bijoutrouvaille/fireward](https://github.com/bijoutrouvaille/fireward)
- Commit: [`ac14c5fa21596a10a15ede30a7b7fb737a4aee8d`](https://github.com/bijoutrouvaille/fireward/tree/ac14c5fa21596a10a15ede30a7b7fb737a4aee8d)
- Upstream suite: `integration/` (TypeScript + Mocha + `ts-mocha` + chai)
- Licence: MIT, © 2017–2020 Bijou Trouvaille; the full notice is in
  [`test/parity/README.md`](../parity/README.md)

The nine `.ward` files and the nine generated `.ts` snapshots in `wards/` were
copied unedited from `integration/wards/`. They are both the e2e inputs and the
TypeScript golden snapshots used by `test/parity/ts-generator.spec.ts`. The
fixture manifest and integrity check live in `test/parity/`.

## Planned adaptation

Upstream's suite is already TypeScript, but its runner and compiler coupling
are not reusable. The rewrite keeps the behavioural assertions and changes the
plumbing:

| Concern      | Upstream                                              | Fireward.ts                                                                                                              |
| ------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Dependencies | `firebase` 9.1.3, `firebase-tools` 9.20.0, Mocha 6    | Current `@firebase/rules-unit-testing`, `firebase`, `firebase-tools`, `vitest`, `typescript`; pinned in `pnpm-lock.yaml` |
| Compiler     | `util/rules.ts` spawns the Stack-built Haskell binary | `test/e2e/util/rules.ts` calls the public `compile` API                                                                  |
| Test runner  | Mocha + `ts-mocha` + chai                             | vitest                                                                                                                   |
| Rules input  | `-i wards/<name>.ward` via the binary                 | `compile(source, { language: "rules" })`                                                                                 |
| Types input  | `-l typescript` via the binary                        | `compile(source, { language: "typescript" })`                                                                            |
| Assertions   | `assertSucceeds` / `assertFails`                      | Unchanged; behavioural, not exact rule text                                                                              |
| Command      | `firebase emulators:exec "ts-mocha …"`                | `pnpm exec firebase emulators:exec --only firestore "vitest run --config test/e2e/vitest.config.ts"`                     |

The nine specs (`arraysAndTuples`, `const`, `expressions`, `logic`,
`optionalTypes`, `paths`, `primitiveTypes`, `simple`, `validations`) cover
roughly 64 assertions. The generated TypeScript types compile-check the
payloads the specs write, so the TS generator is exercised as well as the rules
generator.

## Rules for porting

- Keep upstream semantics: the default is to port every assertion unchanged.
- Any skipped test or changed assertion needs an entry in
  [`docs/deviations.md`](../../docs/deviations.md).
- Keep the fixtures unedited. If generated output changes intentionally,
  regenerate the `wards/*.ts` snapshots and record a deviation if the change is
  observable.
- Do not use `integration/default.rules`; it is stale output from an older
  generator.
