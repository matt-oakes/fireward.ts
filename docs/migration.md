# Migrating from `fireward` 2.0.19

Fireward.ts is a new npm package, not a new release of `fireward`. It is a TypeScript rewrite of the same language and compiler, with a stricter CLI and a small set of new compile-time errors. This guide covers moving an existing project from `fireward` 2.0.19 to `fireward.ts`.

The short version: install `fireward.ts`, keep using the `fireward` binary and the same flags, and fix any file that hits one of the new errors. `.ward` files are source-compatible except for the new errors.

## Install

```sh
npm uninstall -g fireward
npm install -g fireward.ts
```

Or run it without a global install:

```sh
npx fireward.ts -i rules.ward > firestore.rules
```

The npm package is `fireward.ts`; the installed binary is still `fireward`. Fireward.ts requires **Node.js 22 or newer**. There are no native binaries and no Docker image in v1.

## The flags are the same

| Flag                  | Behaviour                                                 |
| --------------------- | --------------------------------------------------------- |
| `-i, --input FILE`    | Read from `FILE`. `-` means stdin.                        |
| `-s, --string STRING` | Read from a string. Cannot be combined with `-i`.         |
| `-o, --output FILE`   | Write to `FILE`. `-` means stdout. The default is stdout. |
| `-l, --lang LANG`     | `rules` (default), `typescript`, or `ts`.                 |
| `--language LANG`     | Alias for `--lang`.                                       |
| `-V, --version`       | Print the package version.                                |
| `-h, --help`          | Print help.                                               |

The old `-c` Docker workaround is gone: unknown flags are now rejected with exit 2. If you copied the upstream Docker command that passed `-c "--lang=typescript"`, remove `-c`.

## Source compatibility

The `.ward` language is unchanged for valid input. The compiler now rejects a few programs that upstream accepted and then miscompiled:

| Code    | New error                                                                 | What to change                                                                  |
| ------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `FW203` | Read and write operations share one `allow` directive on a **typed** path | Split it into `allow read: ...;` and `allow write: ...;` (or `create, update`). |
| `FW204` | A type name is referenced but never declared                              | Declare the type, or fix the spelling.                                          |
| `FW205` | A type name is declared more than once                                    | Remove or rename the duplicate.                                                 |
| `FW208` | A `let` binding name is not an identifier                                 | Use `let name = expression;`.                                                   |
| `FW209` | An integer literal is outside the safe integer range                      | Use a smaller integer, or a float/string if appropriate.                        |

`FW203` only applies to **typed** paths. Untyped `allow read, write: true;` is still valid. `delete` is neither read-ish nor write-ish for this check, because a delete has no incoming data to validate.

Example:

```ward
type User = { name: string }

// Rejected: read and write share one directive on a typed path.
match /users/{userId} is User {
  allow read, write: true;
}

// Accepted: separate directives.
match /users/{userId} is User {
  allow read: true;
  allow write: true;
}
```

Unknown and duplicate type names used to emit calls to undefined or duplicate `is____X` functions. Invalid `let` names could emit `let a.b = ...`. Unsafe integers lost precision silently. These are now compile errors instead of broken rules.

## CLI behaviour changes

The CLI is deliberately stricter. Scripts that relied on the old permissive behaviour need updating.

| Situation                 | `fireward` 2.0.19            | `fireward.ts`                                   |
| ------------------------- | ---------------------------- | ----------------------------------------------- |
| Compile errors            | Exit 0                       | Exit 1; stdout empty; `-o` untouched            |
| Unknown flag              | Silently ignored             | Exit 2 with a usage error                       |
| Positional argument       | Ignored                      | Exit 2                                          |
| `-i` and `-s` together    | Last one wins                | Exit 2                                          |
| Unknown `--lang` value    | Exit 0 with a message        | Exit 2                                          |
| `-h` / `--help`           | Printed to stderr            | Printed to stdout, exit 0                       |
| No input on a TTY         | Blocks waiting for EOF       | Exit 2 with a usage error                       |
| `-i -` / `-o -`           | Literal file named `-`       | stdin / stdout                                  |
| Internal compiler failure | Crash or exit 0              | `FW900`, exit 70                                |
| Read/write failure        | Uncaught exception/callstack | Clean `error: could not read/write ...`, exit 2 |
| `-V`                      | Prints `2.0.19`              | Prints the `fireward.ts` package version        |
| Help text                 | Upstream `usageInfo` text    | New text with flags, exit codes, and examples   |

Other CLI details:

- `-h` and `-V` are recognised as soon as they are reached; later arguments are ignored. An unknown flag **before** them still errors.
- `--` ends option parsing. Anything after it is positional and is an error.
- Short options accept attached values (`-irules.ward`); long options accept `--input=rules.ward` or `--input rules.ward`.
- Repeating `-i`, `-s`, `-o`, or `-l` is last-wins. Supplying both `-i` and `-s` is an error.
- Generated rules have no trailing newline, matching upstream. The CLI writes exactly the generated string. The TypeScript generator mirrors upstream's trailing blank lines.
- `-o` compiles fully before opening the output file. On compile errors the file is untouched; writes are atomic where the platform allows.
- Diagnostics and warnings go to stderr. Generated output goes to stdout or the `-o` file.
- Colour is used only when stderr is a TTY and `NO_COLOR` is unset. There is no `--color` flag in v1.

### Exit codes

| Code | Meaning                                                                                                              |
| ---- | -------------------------------------------------------------------------------------------------------------------- |
| 0    | Success, including warnings-only runs. Output is written.                                                            |
| 1    | Compile errors. Nothing is written; an existing `-o` file is left untouched.                                         |
| 2    | Usage or I/O error: unknown flag, missing value, positional argument, conflicting input, unknown language, bad file. |
| 70   | Internal compiler error (`FW900`). This is a bug in Fireward.ts.                                                     |

## Warnings

Two upstream spellings now produce warnings but still compile:

| Code    | Warning               | Replacement                                                    |
| ------- | --------------------- | -------------------------------------------------------------- |
| `FW301` | `T[n]` is deprecated  | Use `T[]` for an unvalidated list, or `[T, T, T]` for a tuple. |
| `FW302` | `const` is deprecated | Use `readonly`.                                                |

Warnings go to stderr, exit 0, and still write output. There is no `--deny-warnings` flag in v1.

## Numeric model

Fireward.ts uses JavaScript's `number` (IEEE-754 double) for float literals and exact safe integers for integer literals. Upstream used 32-bit Haskell `Float` for floats and rounded integer literals through `Float`.

What this means in practice:

- **Integer literals** must be safe integers (`Number.isSafeInteger`). Values outside ±(2^53 − 1) are `FW209`. Leading zeros are canonicalised: `007` prints as `7`.
- **Float literals** are JavaScript doubles. There is no float32 rounding; high-precision literals may print differently from upstream. The value is the double, not the original decimal text.
- **Printing** is deterministic and shortest-round-trip. The output always has a decimal point or an exponent, so `3.0` prints as `3.0`. Fixed notation is used for scientific exponents −1 through 6; outside that range, `e` notation is used with no `+` and no leading zeros.

Examples:

| Source       | Printed output |
| ------------ | -------------- |
| `0.0`        | `0.0`          |
| `3.14`       | `3.14`         |
| `0.1`        | `0.1`          |
| `0.01`       | `1.0e-2`       |
| `0.0001`     | `1.0e-4`       |
| `1000000.0`  | `1000000.0`    |
| `10000000.0` | `1.0e7`        |

This is the one place where a literal's value can differ from upstream for high-precision input. If you depend on the exact printed form of a float, check your generated rules. See [D18 in the deviation ledger](./deviations.md#d18--numeric-model).

## Docker

There is **no Docker image in v1**. Use `npx fireward.ts` in your build, or a Node base image:

```dockerfile
FROM node:22-alpine

WORKDIR /app
COPY rules.ward .
RUN npx --yes fireward.ts -i rules.ward -o firestore.rules
```

If you previously used the upstream image, remove the old `-c` workaround:

```sh
# Old upstream image: -c was silently ignored because unknown flags were ignored.
cat rules.ward | docker run --rm -i -a stdout -a stdin bijoutrouvaille/fireward -c "--lang=typescript" > types.ts

# Fireward.ts: pass the flag directly.
npx fireward.ts -i rules.ward --lang=typescript > types.ts
```

## No codemod

There is no codemod and no automatic migration tool. The language syntax is unchanged; files that do not hit the new errors compile as before, so most projects only need to update the install and fix the new errors by hand. The new errors are deliberately narrow and name the operation or declaration that needs attention.

If your build used the old permissive CLI behaviour, update the script rather than relying on ignored flags or zero exits.

## What `1.0.0` means

`1.0.0` means **semantic parity with `fireward` 2.0.19**, not byte-identical output. The backwards compatibility tests port the upstream unit and e2e suites; the deviation ledger records every intentional difference. Generated-output quirks are preserved by default: the `is____X` and `is______PathType` names, the wrapper, the TypeScript preamble, spacing, blank lines, and the lack of a trailing newline.

Before 1.0.0 the package is pre-release and the library API is experimental. `1.0.0-beta.1` is published under the `beta` dist-tag once the backwards compatibility tests are green; `1.0.0` follows after a soak.

## Migration checklist

1. Install `fireward.ts` and confirm `fireward -V` prints the new package version.
2. Run your existing `.ward` files through `fireward -i ... --lang=rules` and `--lang=typescript`.
3. Fix any `FW203`, `FW204`, `FW205`, `FW208`, or `FW209` errors.
4. Review `FW301` and `FW302` warnings; replace `T[n]` with `T[]` or a tuple, and `const` with `readonly`.
5. Check generated rules for float formatting changes if you use high-precision literals.
6. Update CI scripts that relied on exit 0 for compile errors, ignored unknown flags, or the old Docker `-c` workaround.
7. Replace Docker usage with `npx fireward.ts` or a Node base image.

## See also

- [Language reference](./language.md)
- [Deviation ledger](./deviations.md)
- [Implementation spec](./spec.md)
- [README](../README.md)
