# EAV Monorepo

This repository is intentionally structured as a **monorepo** so the framework-agnostic runtime and framework adapters evolve together without mixing responsibilities.

## Direction and architecture

- **`@eav/core`**: framework-agnostic engine only (model, parser/evaluator, dependency graph, transactions, validation).
- **`@eav/angular`**: Angular-oriented schema transform and adapter layer.
- Future framework packages (React/Vue/etc.) will be added as separate workspace packages, not inside core.

This separation is a deliberate decision to keep core stable, portable, and adapter-neutral while enabling framework-specific UX and integration patterns to iterate independently.

## Workspace packages

### Libraries
- `packages/core` -> `@eav/core`
- `packages/angular` -> `@eav/angular`

### Demo Apps
- `apps/angular/invoice-demo` -> Angular invoice form demo

## Monorepo commands

- `pnpm run check` - full quality gate across workspace
- `pnpm run test` - run package tests
- `pnpm run build` - build all packages

## Running the Angular Invoice Demo

A complete invoice form demo is available in `apps/angular/invoice-demo`. It showcases:

- Dynamic collections (add/remove line items)
- Computed fields (line totals, subtotals, tax, total)
- Conditional visibility (discount field only shows when subtotal > $1000)
- Real-time validation

### Prerequisites

```bash
# Install dependencies (from repo root)
pnpm install
```

### Serve the demo

```bash
cd apps/angular/invoice-demo
pnpm run start
# or
npx ng serve --open
```

The app will be served at `http://localhost:4200`.

### Build the demo

```bash
cd apps/angular/invoice-demo
pnpm run build
```

Output goes to `apps/angular/invoice-demo/dist/invoice-demo/`.

## Demo Features

The invoice demo uses the full EAV stack:

```typescript
// apps/angular/invoice-demo/src/app/app.component.ts
import { InvoiceDemoComponent } from '@eav/angular/runtime';
```

**Schema features demonstrated:**
- `collection` - Dynamic line items with `appendItem()` / `removeItem()`
- `rule` - Computed fields like `quantity * unitPrice`
- `visibility` - Conditional display based on engine state
- `validations` - Required fields, email format, min/max values
- Built-in functions: `SUM()`, `COUNT()`, `IF()`, `AVG()`
- Custom functions via `engine.registerFunction()`

### Custom functions

Custom functions must be registered before `compile()`, because the function registry is frozen during compilation.

```typescript
import { EavEngine } from '@eav/core';

const engine = new EavEngine();

engine.registerFunction('DOUBLE_SUM', (args) => {
  return args.reduce<number>((sum, value) => sum + Number(value), 0) * 2;
});

engine.compile({
  a: { value: 10 },
  b: { value: 20 },
  result: { rule: 'DOUBLE_SUM(a, b)' },
});
```

Pass an explicit arity when the function should receive a fixed number of arguments:

```typescript
engine.registerFunction('DOUBLE', 1, ([value]) => Number(value) * 2);
```

**Angular features demonstrated:**
- `eav-form` - Host component with reactive forms
- `eav-field` - Dynamic input rendering (text, number, email, computed)
- `eav-collection` - Add/remove items with `@for` control flow
- `eavVisibility` - Directive for conditional show/hide

## Development

### Adding packages to the demo

The demo app is part of the pnpm workspace, so `@eav/core` and `@eav/angular` are already linked:

```json
// apps/angular/invoice-demo/package.json
{
  "dependencies": {
    "@eav/angular": "workspace:*",
    "@eav/core": "workspace:*"
  }
}
```

Changes to the library packages are immediately reflected in the demo (no rebuild needed thanks to Vite).

### Hot reload

The Angular dev server (`ng serve`) watches for file changes and reloads automatically. This includes:
- Changes in `apps/angular/invoice-demo/src/`
- Changes in `packages/angular/src/` (via workspace link)
- Changes in `packages/core/src/` (via workspace link)

## Architecture

```
┌─────────────────────────────────────────────────┐
│  apps/                                          │
│  ├─ angular/                                    │
│  │  └─ invoice-demo/    # Angular CLI app       │
│  │                      # Invoice form demo     │
│  │                                              │
│  ├─ react/              # (future demos)        │
│  └─ vue/                # (future demos)        │
├─────────────────────────────────────────────────┤
│  packages/                                      │
│  ├─ angular/                                    │
│  │  ├─ Schema transform                         │
│  │  ├─ Components (eav-form, eav-field, etc.)   │
│  │  ├─ Directives (eavVisibility)               │
│  │  └─ Services (EavEngineService, etc.)        │
│  │                                              │
│  └─ core/                                       │
│     ├─ Parser & Evaluator                       │
│     ├─ Engine (transactions, recomputation)     │
│     ├─ Built-in functions (SUM, COUNT, etc.)    │
│     └─ Dynamic arrays (appendItem, removeItem)  │
└─────────────────────────────────────────────────┘
```
