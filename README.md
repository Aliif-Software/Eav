# EAV

Entity-Attribute-Value rule and computation engine for schema-driven forms.

[![CI](https://github.com/aliif-software/Eav/actions/workflows/ci.yml/badge.svg)](https://github.com/aliif-software/Eav/actions/workflows/ci.yml)

EAV evaluates cascading calculations, collection aggregates, conditional visibility, and validation rules through a deterministic dependency graph and an AST expression parser (no `eval` or `Function` constructor).

## Packages

| Package | Description |
|---------|-------------|
| [`@aliifsoftware/eav-core`](./packages/core) | Rule engine, expression parser, DAG compiler, schema transform, validation, undo/redo history, and state migrations |
| [`@aliifsoftware/eav-angular`](./packages/angular) | Angular 22 Signal Forms (`@angular/forms/signals`) adapter, form-scoped DI (`provideEavForm`), and custom field renderer registry (`provideEavFieldRenderers`) |
| [`@aliifsoftware/eav-react`](./packages/react) | React hooks (`useEavEngine`, `useEavField`, `useEavHistory`), `<EavForm>` context, recursive `<EavNode>`, pluggable field `renderers`, and headless `<EavCollection>` |

## Quick Start (`@aliifsoftware/eav-core`)

```typescript
import { EavEngine } from '@aliifsoftware/eav-core';

const engine = new EavEngine();
engine.compile({
  price: { value: 100 },
  qty: { value: 2 },
  total: { rule: 'price * qty' },
});

engine.subscribe((cs) => console.log(cs.changes));
engine.dispatch({ type: 'SET_VALUE', path: 'qty', payload: 5, origin: 'USER' });
// cs.changes.total === 500
```

Custom functions must be registered before calling `compile()`.

## Angular Usage & Demo

```bash
pnpm run demo:angular
# http://localhost:4200
```

`<eav-form [schema]="schema" />` automatically renders the entire schema hierarchy (nested object sections by depth level, collection tables, computed displays, conditional visibility, and validation errors). For custom page layouts, project `<eav-node path="..." />` or `<eav-field fieldName="..." />` inside `<eav-form>` and provide `provideEavForm()` on the host component:

```typescript
import { Component } from '@angular/core';
import { EavFormComponent, EavNodeComponent, provideEavForm } from '@aliifsoftware/eav-angular/runtime';

@Component({
  standalone: true,
  imports: [EavFormComponent, EavNodeComponent],
  providers: provideEavForm(),
  template: `
    <!-- Auto-render the full schema tree: -->
    <eav-form [schema]="schema" />

    <!-- Or arrange specific schema nodes in a custom layout: -->
    <eav-form [schema]="schema">
      <eav-node path="price" />
      <eav-node path="total" />
    </eav-form>
  `,
})
export class InvoiceComponent {
  schema = {
    version: '1.0',
    fields: {
      price: { type: 'number' as const, value: 100, ui: { label: 'Price' } },
      total: { type: 'computed' as const, rule: 'price * 2', ui: { label: 'Total' } },
    },
  };
}
```

See [`packages/angular/README.md`](./packages/angular/README.md) for `EavEngineService` signal selectors (`selectNumber`, `selectString`, `selectValue`) and custom renderer registration via `provideEavFieldRenderers()`.

## React Usage & Demo

```bash
pnpm run demo:react
# http://localhost:4201
```

```tsx
import { EavField, EavForm } from '@aliifsoftware/eav-react';

export function PriceForm() {
  return (
    <EavForm
      schema={{ price: { value: 10 }, total: { rule: 'price * 2' } }}
      onValidSubmit={(eav) => console.log(eav.exportState())}
    >
      <EavField path="price" type="number" label="Price" />
      <EavField path="total" type="computed" label="Total" />
    </EavForm>
  );
}
```

See [`packages/react/README.md`](./packages/react/README.md) for hooks, `<EavCollection>`, custom `renderers`, and the optional `@aliifsoftware/eav-react/styles.css` export.

Visibility rules require an explicit `onHide` policy. Empty number inputs commit `null`, and arithmetic on `null` fails with `EVAL_NULL_OPERAND` unless you use `COALESCE`.

## Workspace Scripts

```bash
pnpm run demo:angular # Start Angular invoice demo on :4200
pnpm run demo:react   # Start React invoice demo on :4201
pnpm run check        # Run typecheck, lint, format:check, tests, benchmarks, build, and verify:pack
pnpm run test         # Run unit tests across all packages
pnpm run benchmark    # Run @aliifsoftware/eav-core performance benchmarks
pnpm run build        # Build all packages and demo apps
```

## Repository Layout

```
apps/angular/invoice-demo     Angular invoice demo application
apps/react/invoice-demo       React invoice demo application
packages/core                 Framework-agnostic rule engine and schema transform
packages/angular              Angular Signal Forms adapter and field registry
packages/react                React hooks, form context, and headless primitives
```

## Documentation

- [API Reference](./API.md)
- [Known Limitations](./docs/LIMITATIONS.md)
- [Release Guide](./docs/RELEASING.md)
- [Changelog](./CHANGELOG.md)
- [Style Guide](./STYLE_GUIDE.md)

## License

MIT - see [LICENSE](./LICENSE).
