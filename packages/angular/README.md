# @eav/angular

Angular 22 Signal Forms (`@angular/forms/signals`) adapter, schema transform bindings, and extensible field registry for `@eav/core`.

[API Reference](../../API.md) · [Known Limitations](../../docs/LIMITATIONS.md) · [Invoice Demo](../../apps/angular/invoice-demo)

## Installation

```bash
pnpm add @eav/angular @eav/core
# peerDependencies: @angular/core @angular/common @angular/forms @angular/platform-browser rxjs
```

## Entrypoints

| Import | Description |
|--------|-------------|
| `@eav/angular` | `SchemaTransform` and `NgEavSchema` types |
| `@eav/angular/runtime` | Form services, `provideEavForm()`, `provideEavFieldRenderers()`, components, and directives |

## Dependency Injection

Projected `<eav-field>` and `<eav-collection>` components resolve services from their declaring host component's injector. Always add `provideEavForm()` to the host component's `providers`:

```typescript
import { Component } from '@angular/core';
import { EavFieldComponent, EavFormComponent, provideEavForm } from '@eav/angular/runtime';

@Component({
  standalone: true,
  imports: [EavFormComponent, EavFieldComponent],
  providers: provideEavForm(),
  template: `
    <eav-form [schema]="schema">
      <eav-field fieldName="price" [field]="schema.fields['price']" />
    </eav-form>
  `,
})
export class PricePageComponent {
  schema = {
    version: '1.0',
    fields: {
      price: { value: 100, ui: { label: 'Price', component: 'number' as const } },
    },
  };
}
```

`EavEngineService` is form-scoped rather than a root singleton so multiple `<eav-form>` components can render independently on the same page.

## Custom Field Renderers

Register custom Angular components for specific field types using `provideEavFieldRenderers`:

```typescript
@Component({
  providers: [
    ...provideEavForm(),
    ...provideEavFieldRenderers({
      currency: CustomCurrencyFieldComponent,
    }),
  ],
  // ...
})
```

## Components & Directives

- `eav-form` — Form host emitting `formReady`, `valueChange`, `statusChange`, and `submitted`
- `eav-field` — Renders `text`, `number`, `email`, `date`, `textarea`, `select`, `checkbox`, and `computed` controls or delegates to registered custom renderers
- `eav-collection` — Dynamic collection table with add, remove, clear, and pagination controls
- `[eavVisibility]` — Toggles element visibility from engine visibility rules

## License

MIT
