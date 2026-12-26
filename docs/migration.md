# Migrating from `fireward` 2.0.19

Fireward.ts is a new npm package, not a new release of `fireward`. It is a TypeScript rewrite of the same language and compiler, with a stricter CLI and a small set of new compile-time errors. This guide covers moving an existing project from `fireward@^2.0.19` to `fireward.ts@^1.0.0`.

## tl;dr

The short version is to install `fireward.ts`, keep using the `fireward` binary and the same flags.

For most users this is all that is required as the `.ward` files are source-compatible, however, there are some new erroors the compiler gives which you may hit if your `.ward` files rely on some edge-cases.

## Why a new project?

The upstream Fireward project worked really well, but was no longer being maintained. At the time I worked on this, it had been 5 years since the last release.

The project was written in Haskell and distributed through NPM as a compiled binaries. The macOS one specifically was for Intel only and would soon have stopped working when Rosetta 2 support was ended in macOS 28.

The original project was also fairly slow to compile larger files. On my M4 Pro MacBook Pro, the 1,8000 line 75KB `smoke-test.ward` example file is 26 times quicker to compile to rules with the TypeScript rewrite (881ms vs 33.86ms) and 6.95x quicker to compile to TypeScript types (226.66ms vs 32.63ms). See the benchmarking tool in `bench/` to try for yourself.

This rewrite started as a practical experiment for me as to how to use LLM tools to work on a project. The initial translation of the code was done using that, with human cleanup and testing from an experienced developer afterwards.

## Install

```sh
npm uninstall fireward
npm install fireward.ts
```

Calling the `fireward` binary through your NPM scripts should work exactly as before.

## Compiler errors rather than miscompiling

The `.ward` language is unchanged for valid input, however, the compiler now rejects a few case that the original Fireward accepted but then miscompiled:

| Code    | New error                                                                                                                                                                                                                                   | What to change                                                                  |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `FW203` | Read and write operations share one `allow` directive on a **typed** path. Untyped `allow read, write: true;` is still valid. `delete` is neither read-ish nor write-ish for this check, because a delete has no incoming data to validate. | Split it into `allow read: ...;` and `allow write: ...;` (or `create, update`). |
| `FW204` | A type name is referenced but never declared                                                                                                                                                                                                | Declare the type, or fix the spelling.                                          |
| `FW205` | A type name is declared more than once                                                                                                                                                                                                      | Remove or rename the duplicate.                                                 |
| `FW208` | A `let` binding name is not an identifier                                                                                                                                                                                                   | Use `let name = expression;`.                                                   |
| `FW209` | An integer literal is outside the safe integer range                                                                                                                                                                                        | Use a smaller integer, or a float/string if appropriate.                        |

## CLI behaviour changes

The CLI is deliberately stricter. Scripts that relied on the old permissive behaviour may need updating.

| Situation                  | `fireward` 2.0.19            | `fireward.ts@1.0.0`                             |
| -------------------------- | ---------------------------- | ----------------------------------------------- |
| Compile errors             | Exit 0                       | Exit 1; stdout empty; `-o` untouched            |
| Unknown flag passed to CLI | Silently ignored             | Exit 2 with a usage error                       |
| Positional argument        | Ignored                      | Exit 2                                          |
| `-i` and `-s` together     | Last one wins                | Exit 2                                          |
| Unknown `--lang` value     | Exit 0 with a message        | Exit 2                                          |
| `-h` / `--help`            | Printed to stderr            | Printed to stdout, exit 0                       |
| No input on a TTY          | Blocks waiting for EOF       | Exit 2 with a usage error                       |
| `-i -` / `-o -`            | Literal file named `-`       | stdin / stdout                                  |
| Internal compiler failure  | Crash or exit 0              | `FW900`, exit 70                                |
| Read/write failure         | Uncaught exception/callstack | Clean `error: could not read/write ...`, exit 2 |

## See also

- [Language reference](./language.md)
- [Deviation list](./deviations.md)
- [Implementation spec](./spec.md)
- [README](../README.md)
