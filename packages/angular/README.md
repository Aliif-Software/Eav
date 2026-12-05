# @aliifsoftware/eav-angular

Angular 22 Signal Forms (`@angular/forms/signals`) adapter, recursive schema renderer, and extensible field registry for `@aliifsoftware/eav-core`.

[API Reference](https://github.com/Aliif-Software/Eav/blob/main/API.md) | [Known Limitations](https://github.com/Aliif-Software/Eav/blob/main/docs/LIMITATIONS.md) | [Invoice Demo](https://github.com/Aliif-Software/Eav/tree/main/apps/angular/invoice-demo)

## Installation

```bash
pnpm add @aliifsoftware/eav-angular @aliifsoftware/eav-core
# peerDependencies: @angular/core @angular/common @angular/forms @angular/platform-browser rxjs (^22.0.0)
```

## Entrypoints

| Import | Description |
|--------|-------------|
| `@aliifsoftware/eav-angular` | `SchemaTransform` and `NgEavSchema` types (zero `@angular/*` runtime imports) |
| `@aliifsoftware/eav-angular/runtime` | Partial Ivy AOT Signal Form services, DI providers (`provideEavForm`, `provideEavEngine`, `provideEavEngineOptions`, `provideEavHistory`, `provideEavFunctions`, `provideEavValidators`, `provideEavPlugins`, `provideEavTextResolver`, `provideEavFieldRenderers`), components, typed controls, and directives |

## Automatic and Custom Layout Rendering

Provide `provideEavForm()` on the host component that declares `<eav-form>`:

- **Automatic full-tree rendering:** `<eav-form [schema]="schema" />` renders every root field, nested `object` group, dynamic `collection` table, and `computed` field via `<eav-node>`.
- **Custom layout projection:** project `<eav-node path="..." />`, `<eav-field fieldName="..." />`, or `<eav-collection collectionPath="..." />` inside `<eav-form [schema]="schema">...</eav-form>`. The `[field]` input is optional and resolves from the schema automatically when omitted.
- **Per-form DI scoping:** `EavEngineService`, `EavFormService`, and `EavHistoryService` are form-scoped rather than root singletons, so multiple `<eav-form>` components render independently on the same page.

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

## Engine Selectors and Collection Helpers

`EavEngineService` exposes reactive signal selectors and collection helpers so components do not read blackboard nodes or parse paths manually:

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

- `selectValue(path)`, `selectNumber(path, fallback?)`, `selectString(path, fallback?)`, and `selectBoolean(path, fallback?)`: reactive selectors accepting a path string, a `Signal<string>`, or a lazy getter `() => string`.
- `selectFieldSlice(path)`: returns a cached `FieldSlice` with `Object.is` equality so unrelated field edits or async validations trigger zero downstream recomputations.
- `getUiSchema()` and `resolveUiField(path)`: expose resolved `AuthoringSchema` UI metadata directly on `EavEngineService`.
- `getValidationResults()` and `getValidationSummary()`: surface merged synchronous and resolved asynchronous validation results (or await pending async checks before submit).
- `onStateChange(fn)` and `onCompile(fn)`: subscribe to lightweight imperative notifications and return an unsubscribe function.
- `collectionRowKeys(collectionPath)`: returns core-managed stable keys in ascending concrete index order with structural equality so unrelated edits do not trigger downstream recomputation.
- `rowKeyAt(collectionPath, index)` and `fieldPathForRowKey(collectionPath, rowKey, prop)`: resolve concrete engine indices to stable keys and sparse-index-safe field paths (returning `''` for deleted rows).
- `removeByKey(collectionPath, rowKey)` and `clearCollection(collectionPath)`: remove rows without tracking raw numeric indices; core preserves exact row keys across rollback, undo, redo, and `importState()`.

## Domain Extensions, SSR, and Reactive i18n

Register custom functions, validators, plugins, history, and an optional initial `EavSchema` or `AuthoringSchema` through composable DI providers so extensions apply before `compile()` freezes the function registry:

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

- **Composable extensions:** `provideEavEngineOptions()`, `provideEavFunctions()`, `provideEavValidators()`, and `provideEavPlugins()` forward `EngineOptions` (`defaultPrecision`, `clock`, `timeZone`, `idGenerator`, `onTrace`) and register extensions (including `pure?: boolean` function metadata) prior to compilation. `provideEavEngine(schema, { engineOptions })` and `EavEngineService.compile(schema, { engineOptions })` also accept per-call `EngineOptions`.
- **Angular 22 AOT and SSR safety:** `@aliifsoftware/eav-angular/runtime` ships partial Ivy compiled metadata for AOT builds, and all provider helpers use `useFactory` so they run cleanly in Angular SSR, Vitest, and non-DOM Node environments without the Angular Linker (verified in `tests/ssr.spec.ts`).
- **History:** `provideEavHistory()` (or `provideEavForm()`) registers form-scoped `EavHistoryService`, wrapping `EngineHistory` with `canUndo`, `canRedo`, `depth`, `undo()`, `redo()`, `clear()`, and `migrate()`.
- **Reactive i18n:** `provideEavTextResolver()` binds `EAV_TEXT_RESOLVER` to a plain object (`useValue`) or an injectable signal-backed service (`useExisting`) so built-in `<eav-field-shell>`, `<eav-field>`, `<eav-select-control>`, `<eav-radio-control>`, and `<eav-checkbox-control>` components resolve labels, hints, validation messages, and option labels reactively when locale signals change.
- **Visibility and validation rules:** every visibility rule requires an explicit `onHide` policy (`omit`, `preserve`, or `reset`). Hidden paths are skipped by validation in both Core and the Signal Forms adapter. Use `requiredTrue` for consent checkboxes because `required` accepts `false`.

## Custom Field Renderers

`EavFieldRegistryService` comes pre-seeded with built-in typed Signal Form controls (`text`, `email`, `date`, `number`, `textarea`, `select`, `checkbox`, `radio`, `computed`). Override any built-in type or register custom control components extending `EavControlBase` via `provideEavFieldRenderers()`:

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

## Components and Directives

- `eav-form`: Signal Form host (`FormRoot`); auto-renders the schema tree by default, compiles in `ngOnInit` / `ngOnChanges`, gates `submitted` on `ValidationSummary.ready`, and emits `formReady`, `valueChange`, `statusChange`, `submitted`, and `invalidSubmit`.
- `eav-node`: recursive schema node renderer dispatching by depth `level`, `type` (`object`, `collection`, leaf field), and engine `visibility` rule.
- `eav-field`: resolves the field control from `EavFieldRegistryService` and wraps it in `<eav-field-shell>`.
- `eav-field-shell`: shared field presentation wrapper handling labels, required indicators, hints, and validation error alerts.
- `eav-collection`: dynamic collection table with add, remove, batched clear, and pagination controls.
- `[eavVisibility]`: declarative host-binding visibility directive for arbitrary DOM elements.

## Styling

Component styles are exported as a single optional stylesheet (`@aliifsoftware/eav-angular/styles.css`) backed by `--eav-*` CSS custom properties with standard system-color fallbacks. Import it once in your global stylesheet when using the built-in component layouts:

```css
@import '@aliifsoftware/eav-angular/styles.css';
```

## License

MIT
