# Releasing

## Version Policy (`0.x`)

Packages in this monorepo are versioned together:

- `@eav/core`
- `@eav/angular`
- `@eav/react`

During `0.x` development, use patch increments for bug fixes and minor increments for new features or breaking changes documented in `CHANGELOG.md`.

## Pre-Release Checklist

Run the full verification suite from the workspace root:

```bash
pnpm install
pnpm run check
```

Verify that:

- [ ] `CHANGELOG.md` includes an entry for the target version
- [ ] `version` fields match across `packages/core/package.json`, `packages/angular/package.json`, and `packages/react/package.json`
- [ ] `docs/LIMITATIONS.md` and `API.md` reflect any public API changes
- [ ] CI passes on the target commit

## Tagging and Publishing

```bash
git checkout main
git pull
git tag v0.1.0
git push origin v0.1.0
```

Pushing a `v*` tag triggers the GitHub Actions **Release** workflow, which:

1. Runs `pnpm run check`
2. Publishes `@eav/core`, `@eav/angular`, and `@eav/react` to npm if the repository secret `NPM_TOKEN` is configured

## Post-Release

1. Create a GitHub Release from the pushed tag using the corresponding section from `CHANGELOG.md`.
2. Ensure an empty `## [Unreleased]` section remains at the top of `CHANGELOG.md`.
