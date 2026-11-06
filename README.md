# Fireward.ts

A TypeScript rewrite of [Fireward](https://github.com/bijoutrouvaille/fireward): a compiler for Firestore security rules that also generates TypeScript types. Write one `.ward` file, get rules that validate your data and TypeScript declarations that describe it.

```ward
type User = {
  name: string
  age?: int
  readonly uid: string
}

match /users/{userId} is User {
  allow read: true;
  allow create, update: if request.auth != null && request.auth.uid == userId;
  allow delete: false;
}
```

## Status

**Pre-release.** The package is at `1.0.0-beta.1`: the backwards compatibility tests are green on Node 22 and 24, and `1.0.0` follows after a soak. `1.0.0` will mean **semantic parity with `fireward` 2.0.19**, not byte-identical output. Every deliberate difference is recorded in [docs/deviations.md](docs/deviations.md), and the implementation contract is [docs/spec.md](docs/spec.md).

## Install

Fireward.ts requires **Node.js 22 or newer**. The npm package is `fireward.ts`; the installed binary is still called `fireward`.

```sh
# Global install
npm install -g fireward.ts

# Or run without installing
npx fireward.ts --help
```

There are no native binaries and no Docker image in v1.

## Quick start

Create `rules.ward`:

```ward
type Post = {
  title: string
  body: string
  authorId: string
  published: bool
}

match /posts/{postId} is Post {
  allow read: true;
  allow create, update: if request.auth != null
    && request.auth.uid == request.resource.data.authorId;
  allow delete: if request.auth != null
    && request.auth.uid == resource.data.authorId;
}
```

Generate Firestore rules:

```sh
fireward -i rules.ward > firestore.rules
```

Generate TypeScript types:

```sh
fireward -i rules.ward --lang=typescript > types.ts
```

Read from stdin and write to stdout:

```sh
cat rules.ward | fireward > firestore.rules
fireward -i - -o - < rules.ward
```

The generated rules include the `rules_version = '2';` and `service cloud.firestore` wrapper automatically. Do not add that wrapper yourself.

## CLI

```
fireward [options]

Input:
  -i, --input FILE       read from FILE ("-" for stdin)
  -s, --string STRING    read from STRING
  (default: stdin)

Output:
  -o, --output FILE      write to FILE ("-" for stdout)
  (default: stdout)
  -l, --lang LANG        rules (default) | typescript | ts
      --language LANG    alias for --lang

Other:
  -V, --version          print version
  -h, --help             show help
```

| Flag                  | Meaning                                                                         |
| --------------------- | ------------------------------------------------------------------------------- |
| `-i, --input FILE`    | Read from `FILE`; `-` means stdin.                                              |
| `-s, --string STRING` | Read from the given string. Cannot be combined with `-i`.                       |
| `-o, --output FILE`   | Write to `FILE`; `-` means stdout. The default is stdout.                       |
| `-l, --lang LANG`     | Output language: `rules` (default), `typescript`, or `ts`. Case-sensitive.      |
| `--language LANG`     | Alias for `--lang`.                                                             |
| `-V, --version`       | Print the `fireward.ts` package version and exit.                               |
| `-h, --help`          | Print help to stdout and exit.                                                  |
| `--`                  | End option parsing. Anything after it is a positional argument and is an error. |

Repeating `-i`, `-s`, `-o`, or `-l` is last-wins. Short options accept an attached value (`-irules.ward`); long options accept `--input=rules.ward` or `--input rules.ward`.

### Exit codes

| Code | Meaning                                                                                                              |
| ---- | -------------------------------------------------------------------------------------------------------------------- |
| 0    | Success, including warnings-only runs. Output is written.                                                            |
| 1    | Compile errors. Nothing is written; an existing `-o` file is left untouched.                                         |
| 2    | Usage or I/O error: unknown flag, missing value, positional argument, conflicting input, unknown language, bad file. |
| 70   | Internal compiler error (`FW900`). This is a bug in Fireward.ts.                                                     |

Diagnostics and warnings go to stderr. Generated output goes to stdout or the `-o` file. If stdin is a terminal and no input flag is given, the CLI reports an error instead of blocking on stdin. Generated rules have no trailing newline, matching upstream Fireward.

## Documentation

- [Language reference](docs/language.md): the full `.ward` language, from types and paths to expressions, validations, the numeric model, and diagnostics.
- [Migration guide](docs/migration.md): moving from `fireward` 2.0.19, including the new errors, CLI changes, warnings, numerics, and Docker.
- [Deviation ledger](docs/deviations.md): every intentional difference from upstream, with rationale and affected tests.
- [Implementation spec](docs/spec.md): the rewrite's contract, architecture, and test plan.
- [Architecture decisions](docs/adr/): the five ADRs behind the rewrite.

## Library API

The compiler is also available as a library. It is experimental before 1.0.0.

```ts
import { compile, parse } from "fireward.ts";

const { ast, diagnostics, output } = compile(source, {
  language: "rules", // or "typescript"
  fileName: "rules.ward",
});

const parsed = parse(source);
```

`parse` never throws for user errors: it returns the AST and diagnostics. `compile` returns `output` only when there are no error diagnostics; warnings still produce output. Internal invariant failures throw `InternalCompilerError`, which the CLI renders as `FW900`.

## Development

```sh
pnpm install
pnpm test          # format, lint, types, unit, and backwards compatibility
pnpm build
pnpm test:e2e      # Firestore emulator; requires Java 21+
```

The e2e suite is not part of `pnpm test` because it needs the emulator. See [test/e2e/README.md](test/e2e/README.md) for the harness details.

## Releasing

Releases are cut from a `v*` tag whose version matches `package.json`. The
release workflow runs the check suite, builds the package, publishes it to npm
with provenance, and creates a GitHub Release with generated notes.

- `1.0.0-beta.x` tags publish under the `beta` dist-tag and are marked as
  pre-releases on GitHub.
- Stable tags publish under `latest`.

The release workflow runs the check suite and the e2e suite before publishing.

## Licence and attribution

Fireward.ts is MIT licensed, © 2026 Matt Oakes. It is a TypeScript rewrite of Fireward, which is MIT licensed, © 2017–2020 Bijou Trouvaille. The original copyright and licence text are preserved in [LICENSE](LICENSE). Ported fixtures and tests retain their upstream provenance; see [test/backwards-compatibility/README.md](test/backwards-compatibility/README.md).
