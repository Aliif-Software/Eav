# Contributing

Read `DESIGN.md` before changing code. It records the design rules, settled contracts, verified
invariants, and error code contract. If a change conflicts with it, update `DESIGN.md` in the same
pull request and explain why.

## Setup

Use Node 24 and pnpm 11.

```bash
pnpm install
pnpm run check
```

`pnpm run check` runs typecheck, lint, format check, unit tests, benchmarks, builds, and package
verification. It must pass before a pull request is ready.

## Layout

`packages/core` contains the engine, parser, dependency graph, schema transform, validation,
history, and migrations. `packages/angular` and `packages/react` are thin adapters. Demo apps live
under `apps/`. Shared documentation content lives in `apps/shared`.

Core owns the rules. Adapters read Core state. Do not reimplement visibility, validation, or
coercion in adapter code.

## Writing style

Use plain prose in documentation. Do not use em dashes, en dashes, arrows, emojis, decorative
symbols, section signs, or heavy emphasis. Keep code and file paths in backticks.

## Changes

Keep changes small and focused. Add a regression test that fails before the change and passes
after it. Use named constants instead of repeated strings and numbers. Prefer discriminated unions
over optional flags. Breaking changes are allowed at this stage, but they must be listed in
`CHANGELOG.md`.

Update `API.md`, `README.md`, and relevant package READMEs when a public contract changes.
