# Releasing

## Version Policy (`0.x`)

Packages in this monorepo are versioned together:

- `@aliifsoftware/eav-core`
- `@aliifsoftware/eav-angular`
- `@aliifsoftware/eav-react`

During `0.x` development, use patch increments for bug fixes and minor increments for new features or breaking changes documented in `CHANGELOG.md`.

## Preview Releases

Preview builds use a prerelease version across all three packages, for example `0.1.0-beta.5`, a matching `publishConfig.tag` (for example `"beta"`), and a matching git tag `v0.1.0-beta.5`. The Release workflow verifies that all three packages match and stages prerelease versions under their configured dist-tag (defaulting to `beta` for `-beta.*`, `rc` for `-rc.*`, or `next` otherwise):

```bash
# Set the same prerelease version and publishConfig.tag in all three package.json files, then:
git tag v0.1.0-beta.5
git push origin v0.1.0-beta.5
```

Consumers install the preview with:

```bash
pnpm add @aliifsoftware/eav-core@beta @aliifsoftware/eav-angular@beta @aliifsoftware/eav-react@beta
```

Stable versions (e.g. `0.1.0`) are published under `latest`.

## Pre-Release Checklist

Run the full verification suite from the workspace root:

```bash
pnpm install
pnpm run check
node scripts/verify-release.mjs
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
2. Stages `@aliifsoftware/eav-core`, `@aliifsoftware/eav-angular`, and `@aliifsoftware/eav-react` on npm

Each staged release is reviewed and approved by a maintainer on npmjs.com before it becomes public.

## Post-Release

1. Create a GitHub Release from the pushed tag using the corresponding section from `CHANGELOG.md`.
2. Ensure an empty `## [Unreleased]` section remains at the top of `CHANGELOG.md`.
