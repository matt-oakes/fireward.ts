# Fireward.ts

A TypeScript rewrite of [Fireward](https://github.com/bijoutrouvaille/fireward), a compiler for Firestore security rules that also generates TypeScript types.

Write one `.ward` file, get rules that validate your data and TypeScript declarations that describe it.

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

> [!TIP]
> **Migrating from `fireward`?**
> This project should be a drop in replacement, however, take a look at the [migration guide](docs/migration.md) for details about moving from `fireward` 2.0.19.

## Install

Fireward.ts requires **Node.js 22 or newer**. Install it using one of these:

```sh
npm install --save-dev fireward.ts
pnpm add --dev fireward.ts
yarn add --dev fireward.ts
```

You can also run it directly without installing it in your project:

```sh
npx fireward.ts --help
pnpx fireward.ts --help
```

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

Generate Firestore rules to deploy using Firebase CLI:

```sh
fireward -i rules.ward > firestore.rules
```

Generate TypeScript types to use in your project:

```sh
fireward -i rules.ward --lang=typescript > types.ts
```

## CLI usage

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

| Flag                               | Meaning                                                                    |
| ---------------------------------- | -------------------------------------------------------------------------- |
| `-i, --input FILE`                 | Read from `FILE`; `-` means stdin.                                         |
| `-s, --string STRING`              | Read from the given string. Cannot be combined with `-i`.                  |
| `-o, --output FILE`                | Write to `FILE`; `-` means stdout. The default is stdout.                  |
| `-l, --lang LANG, --language LANG` | Output language: `rules` (default), `typescript`, or `ts`. Case-sensitive. |
| `-V, --version`                    | Print the `fireward.ts` package version and exit.                          |
| `-h, --help`                       | Print help to stdout and exit.                                             |

## Further Documentation

- [Language reference](docs/language.md): the full `.ward` language, from types and paths to expressions, validations, the numeric model, and diagnostics.
- [Deviation list](docs/deviations.md): every intentional difference from upstream `fireward`, with rationale and affected tests.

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

## Licence and attribution

Fireward.ts is MIT licensed, © 2026 Matt Oakes. It is a TypeScript rewrite of Fireward, which is MIT licensed, © 2017–2020 Bijou Trouvaille. The original copyright and licence text are preserved in [LICENSE](LICENSE). Ported fixtures and tests retain their upstream provenance; see [test/backwards-compatibility/README.md](test/backwards-compatibility/README.md).
