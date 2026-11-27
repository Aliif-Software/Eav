# Releasing

## Version policy (0.x)

- **0.1.x** — experimental. Breaking changes allowed with changelog notes.
- Prefer patch bumps for fixes; minor for features until 1.0.

Packages are versioned together today: `@eav/core`, `@eav/angular`, `@eav/react`.

## Pre-flight

```bash
pnpm install
pnpm run check
```

Confirm:

- [ ] `CHANGELOG.md` has the release section filled
- [ ] package versions match (e.g. `0.1.0`)
- [ ] `docs/LIMITATIONS.md` still honest
- [ ] CI green on the merge commit

## Tag + publish

```bash
git checkout main
git pull
git tag v0.1.0
git push origin v0.1.0
```

GitHub Actions **Release** workflow:

1. Runs full `pnpm check`
2. Publishes to npm **only if** repository secret `NPM_TOKEN` is set

Without `NPM_TOKEN`, the tag still marks the release; publish is skipped.

## npm org

Packages publish as public scopes:

- `@eav/core`
- `@eav/angular`
- `@eav/react`

Ensure the npm account can publish the `@eav` scope (or rename scope before first publish if the org is unavailable).

## After release

1. Create a GitHub Release from the tag; paste changelog section.
2. Open `## [Unreleased]` again in `CHANGELOG.md` on `main`.
