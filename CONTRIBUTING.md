# Contribution guide

## Development

Install development dependencies with pnpm:

```sh
pnpm install
```

Run tests and checks:

```sh
pnpm test:types                   # Type check
pnpm test:format                  # Ensure all files are formatted correctly using oxfmt
pnpm test:lint                    # Check for issues using oxlint
pnpm test:unit                    # Unit test the TypeScript code
pnpm test:backwards-compatibility # Ensure the code is backwards compatible with Fireward
pnpm test:e2e                     # Run end-to-end tests using the Firebase emulator
pnpm test                         # Run all of the above tests
```

Build for release:

```sh
pnpm build
```

## Releasing

Releases are cut from a `v*` tag whose version matches `package.json`. The
release workflow runs the check suite, builds the package, publishes it to npm
with provenance, and creates a GitHub Release with generated notes.

- `1.0.0-beta.x` tags publish under the `beta` dist-tag and are marked as
  pre-releases on GitHub.
- Stable tags publish under `latest`.

The release workflow runs the check suite and the e2e suite before publishing.
