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
      <eav-field fieldName="price" />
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

`EavEngineService` is form-scoped rather than a root singleton so multiple `<eav-form>` components can render independently on the same page. The `field` input on `<eav-field>` and `<eav-collection>` is optional — when omitted, the field is resolved from the schema by `fieldName` / `collectionPath`.

## Engine Selectors

`EavEngineService` exposes reactive signal selectors and collection helpers so components don't inspect blackboard nodes or parse paths themselves:

```typescript
readonly subtotal = this.engineService.selectNumber('subtotal');
readonly customer = this.engineService.selectString('customerName');
readonly discount = this.engineService.selectValue('discountAmount');
readonly items = computed(() => this.engineService.collectionIndices('items'));

this.engineService.clearCollection('items');
```

`selectValue`, `selectNumber`, and `selectString` also accept a path signal or a lazy path getter. Use `onStateChange(fn)` for lightweight imperative subscriptions (returns an unsubscribe function).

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
