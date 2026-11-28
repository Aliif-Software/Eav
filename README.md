# EAV

**Experimental 0.1.0** — Entity–Attribute–Value rule engine for complex forms.

Framework-agnostic core with Angular and React adapters. Built for cascading calculations, collections, visibility, and validation without `eval`.

[![CI](https://github.com/abdebek/Eav/actions/workflows/ci.yml/badge.svg)](https://github.com/abdebek/Eav/actions/workflows/ci.yml)

> **Not a 1.0.** Core is the product; adapters are evolving. Read [docs/LIMITATIONS.md](./docs/LIMITATIONS.md) before production use.

## Why this exists

Dynamic forms usually grow into spaghetti: ad-hoc formulas, partial recompute, framework lock-in. EAV keeps:

- **Deterministic recompute** via a dependency graph + transactions
- **Portable rules** as a small expression language (AST, not `eval`)
- **Adapters** that do not pollute the core

## Packages

| Package | Role | Maturity |
|---------|------|----------|
| [`@eav/core`](./packages/core) | Engine, parser, graph, validation, history, migrations | Alpha / strongest |
| [`@eav/angular`](./packages/angular) | Schema transform + form components | Alpha |
| [`@eav/react`](./packages/react) | Hooks + minimal UI | Prototype |

**Repo:** [github.com/abdebek/Eav](https://github.com/abdebek/Eav) · **Version:** `0.1.0`

## Quick start (core)

```bash
pnpm install
pnpm --filter @eav/core test
```

```typescript
import { EavEngine } from '@eav/core';

const engine = new EavEngine();
engine.compile({
  price: { value: 100 },
  qty: { value: 2 },
  total: { rule: 'price * qty' },
});

engine.subscribe((cs) => console.log(cs.changes));
engine.dispatch({ type: 'SET_VALUE', path: 'qty', payload: 5, origin: 'USER' });
// total → 500
```

Custom functions must be registered **before** `compile()`.

## Angular demo

```bash
pnpm run demo:angular
# http://localhost:4200
```

Shows collections, computed totals, conditional discount visibility, validation, finalize history.

**DI:** projected fields need the host to provide services:

```typescript
providers: provideEavForm()
```

See [`packages/angular/README.md`](./packages/angular/README.md).

## React demo & minimal usage

```bash
pnpm run demo:react
# http://localhost:4201
```

```tsx
import { EavForm, EavField } from '@eav/react';

<EavForm schema={{ price: { value: 10 }, total: { rule: 'price * 2' } }}>
  <EavField path="price" type="number" label="Price" />
  <EavField path="total" type="computed" label="Total" />
</EavForm>
```

## Monorepo commands

```bash
pnpm run demo:angular # start Angular 22 invoice demo on :4200
pnpm run demo:react   # start React 19 invoice demo on :4201
pnpm run check        # typecheck + lint + format + test + benchmark + build + verify:pack
pnpm run test
pnpm run benchmark    # latency budgets — fail on regression
pnpm run build
```

## Architecture

```
apps/angular/invoice-demo     Angular 22 invoice demo
apps/react/invoice-demo       React 19 invoice demo (with EngineHistory undo/redo)
packages/angular              Angular reactive form adapter & field registry
packages/react                React hooks, form context, renderer registry & UI
packages/core                 Framework-agnostic rule engine & schema transform
```

## Docs

| Doc | Contents |
|-----|----------|
| [API.md](./API.md) | Public API reference |
| [docs/LIMITATIONS.md](./docs/LIMITATIONS.md) | What 0.1 does *not* promise |
| [docs/RELEASING.md](./docs/RELEASING.md) | Tag + npm publish |
| [CHANGELOG.md](./CHANGELOG.md) | Version history |
| [STYLE_GUIDE.md](./STYLE_GUIDE.md) | Contribution style |

## Status of this release

**Ship as experimental 0.1.0** for early adopters and feedback.

Do **not** treat as a certified ledger, multiplayer CRDT form, or stable forever API.

The bar we *do* meet:

- Strong automated tests and CI (unit + benchmarks + build; e2e on PR)
- No `eval` / `Function` constructor for rules
- Clear monorepo boundaries
- Documented limitations

## License

MIT — see [LICENSE](./LICENSE).
