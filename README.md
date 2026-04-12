# EAV Monorepo

This repository is intentionally structured as a **monorepo** so the framework-agnostic runtime and framework adapters evolve together without mixing responsibilities.

## Direction and architecture

- **`@eav/core`**: framework-agnostic engine only (model, parser/evaluator, dependency graph, transactions, validation).
- **`@eav/angular`**: Angular-oriented schema transform and adapter layer.
- Future framework packages (React/Vue/etc.) will be added as separate workspace packages, not inside core.

This separation is a deliberate decision to keep core stable, portable, and adapter-neutral while enabling framework-specific UX and integration patterns to iterate independently.

## Workspace packages

- `packages/core` -> `@eav/core`
- `packages/angular` -> `@eav/angular`

## Monorepo commands

- `pnpm run check` - full quality gate across workspace
- `pnpm run test` - run package tests
- `pnpm run build` - build all packages

