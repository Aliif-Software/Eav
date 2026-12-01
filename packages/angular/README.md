# @aliifsoftware/eav-angular

Angular 22 Signal Forms (`@angular/forms/signals`) adapter, recursive schema renderer, and extensible field registry for `@aliifsoftware/eav-core`.

[API Reference](../../API.md) · [Known Limitations](../../docs/LIMITATIONS.md) · [Invoice Demo](../../apps/angular/invoice-demo)

## Installation

```bash
pnpm add @aliifsoftware/eav-angular @aliifsoftware/eav-core
# peerDependencies: @angular/core @angular/common @angular/forms @angular/platform-browser rxjs (^22.0.0)
```

## Entrypoints

| Import | Description |
|--------|-------------|
| `@aliifsoftware/eav-angular` | `SchemaTransform` and `NgEavSchema` types (zero `@angular/*` runtime imports) |
| `@aliifsoftware/eav-angular/runtime` | Partial Ivy AOT Signal Form services, `provideEavForm()`, `provideEavEngine()`, `provideEavHistory()`, `provideEavFunctions()`, `provideEavValidators()`, `provideEavPlugins()`, `provideEavTextResolver()`, `provideEavFieldRenderers()`, components, typed controls, and directives |

## Automatic & Custom Layout Rendering

Provide `provideEavForm()` on the host component that declares `<eav-form>`:

- **Automatic full-tree rendering:** `<eav-form [schema]="schema" />` automatically renders every root field, nested `object` group, dynamic `collection` table, and `computed` field via `<eav-node>`.
- **Custom layout projection:** Project `<eav-node path="..." />`, `<eav-field fieldName="..." />`, or `<eav-collection collectionPath="..." />` inside `<eav-form [schema]="schema">...</eav-form>`. The `[field]` input is optional: when omitted, it is resolved automatically from the schema.

```typescript
import { Component } from '@angular/core';
import { EavFormComponent, EavNodeComponent, provideEavForm } from '@aliifsoftware/eav-angular/runtime';

@Component({
  standalone: true,
  imports: [EavFormComponent, EavNodeComponent],
  providers: provideEavForm(),
  template: `
    <eav-form [schema]="schema">
      <div class="grid grid-cols-2 gap-4">
        <eav-node path="price" />
        <eav-node path="total" />
      </div>
    </eav-form>
  `,
})
export class PricePageComponent {
  schema = {
    version: '1.0',
    fields: {
      price: { type: 'number' as const, value: 100, ui: { label: 'Price' } },
      total: { type: 'computed' as const, rule: 'price * 2', ui: { label: 'Total' } },
    },
  };
}
```

`EavEngineService`, `EavFormService`, and `EavHistoryService` are form-scoped rather than root singletons so multiple `<eav-form>` components can render independently on the same page. `EavHistoryService` wraps `EngineHistory` with undo, redo, clear, and migrate.

## Engine Selectors

`EavEngineService` exposes reactive signal selectors and collection helpers so components do not need to inspect blackboard nodes or parse paths manually:

```typescript
readonly subtotal = this.engineService.selectNumber('subtotal');
readonly customer = this.engineService.selectString('customerName');
readonly taxable = this.engineService.selectBoolean('isTaxable');
readonly discount = this.engineService.selectValue('discountAmount');
readonly amountSlice = this.engineService.selectFieldSlice('amount');
readonly items = computed(() => this.engineService.collectionIndices('items'));
readonly rowKeys = this.engineService.collectionRowKeys('items');

this.engineService.clearCollection('items');
```

`selectValue`, `selectNumber`, `selectString`, `selectBoolean`, and `selectFieldSlice` accept a path string, a `Signal<string>`, or a lazy getter `() => string`. `selectFieldSlice()` returns a cached `FieldSlice` with `Object.is` equality so unrelated field edits or async validations trigger zero downstream recomputations. When compiled from an `AuthoringSchema`, `getUiSchema()` and `resolveUiField(path)` expose the resolved authoring metadata directly on `EavEngineService`, and `getValidationResults()` / `getValidationSummary()` surface merged sync and async validations. Use `onStateChange(fn)` for lightweight imperative notifications (returns an unsubscribe function). `collectionRowKeys()` returns core-managed stable keys in ascending concrete index order with structural equality so unrelated edits do not trigger downstream recomputation; `rowKeyAt()` resolves a concrete engine index to its key; `fieldPathForRowKey()` returns a sparse-index-safe field path or an empty string for a deleted row; `removeByKey()` removes a row without tracking raw numeric indices. Core preserves exact row keys across rollback, undo, redo, and `importState()`.

## Domain Extensions & Reactive i18n

Register custom functions, validators, plugins, history, and an optional initial `EavSchema` or `AuthoringSchema` declaratively through composable DI providers so extensions are registered before `compile()` freezes the function registry. `@aliifsoftware/eav-angular/runtime` ships partial Ivy compiled metadata for Angular 22 AOT builds, and its provider helpers use `useFactory` so they also work in Vitest and Node test runners without the Angular Linker:

```typescript
@Component({
  providers: [
    ...provideEavEngine(domainSchema, { schemaVersion: '1.2.0' }),
    provideEavHistory(),
    provideEavFunctions(domainFunctions),
    provideEavValidators(domainValidators),
    provideEavPlugins(domainPlugins),
    provideEavTextResolver(AppI18nService),
  ],
})
```

`provideEavTextResolver()` binds `EAV_TEXT_RESOLVER` to a plain object (`useValue`) or an injectable signal-backed service (`useExisting`) so built-in `<eav-field-shell>`, `<eav-field>`, `<eav-select-control>`, `<eav-radio-control>`, and `<eav-checkbox-control>` components resolve labels, hints, validation messages, and option labels reactively when locale signals change.

Visibility rules require an explicit `onHide` policy. Hidden paths are skipped by validation in both Core and the Signal Forms adapter. Use `requiredTrue` for consent checkboxes because `required` accepts `false`.

## Custom Field Renderers

`EavFieldRegistryService` comes pre-seeded with built-in strongly-typed Signal Form controls (`text`, `email`, `date`, `number`, `textarea`, `select`, `checkbox`, `radio`, `computed`). Override any built-in type or register custom control components (extending `EavControlBase`) via `provideEavFieldRenderers`:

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

- `eav-form`: Signal Form host (`FormRoot`); auto-renders the schema tree by default and emits `formReady`, `valueChange`, `statusChange`, and `submitted`
- `eav-node`: Recursive schema node renderer that dispatches by depth `level`, `type` (`object`, `collection`, leaf field), and engine `visibility` rule
- `eav-field`: Resolves the field control from `EavFieldRegistryService` and wraps it in `<eav-field-shell>`
- `eav-field-shell`: Shared field presentation wrapper handling labels, required indicators, hints, and validation error alerts
- `eav-collection`: Dynamic collection table with add, remove, batched clear, and pagination controls
- `[eavVisibility]`: Declarative host-binding visibility directive for arbitrary DOM elements

## License

MIT
