# Contributing

## Getting set up

```bash
make init
make test
```

Node 26 (`nvm use`). `make test` runs vitest in Node: the package runs on every platform, so it
is proven where no platform helps.

## Before you open a pull request

```bash
make verify-format
make test
make build
```

`make verify-format` formats, lints, type-checks and runs `doctor`, then fails if any of that left
the tree dirty — the same check CI runs.

## What a good change looks like

- **It serves the [manifesto](MANIFESTO.md).** Read [`AGENTS.md`](AGENTS.md) too: it says what
  the build enforces.
- **A test that would fail without it.**
- **A reason in the code.** Exported symbols carry a JSDoc block saying why the thing is the way
  it is; a comment that repeats the signature is noise.
- **Platform-neutral.** No React, no DOM, no Node outside the generator — `make doctor` catches
  it.

## Versions

The package follows [Semantic Versioning](https://semver.org): what breaks an application that already works comes
only in a major version, and a minor or a patch is taken without changing anything.

- **What counts** is every name the package exports by its entries, with what it takes and what it answers.
- **A pull request that breaks one** is titled `major(#ticket)!: what changes` and carries the label `major`, which is
  what raises the number. Its description says what an application changes, name by name.
- **The number is set by the release pipeline**, never by hand in a pull request.
