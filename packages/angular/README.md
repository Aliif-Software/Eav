# @eav/angular

**Experimental 0.1.0** — Angular schema transform and form adapter for `@eav/core`.

[Limitations](../../docs/LIMITATIONS.md) · [Demo](../../apps/angular/invoice-demo)

## Install

```bash
pnpm add @eav/angular @eav/core
# peers: @angular/core @angular/common @angular/forms @angular/platform-browser rxjs
```

## Entrypoints

| Import | Contents |
|--------|----------|
| `@eav/angular` | Schema transform re-exports (`SchemaTransform`, `NgEavSchema`) |
| `@eav/angular/runtime` | Services, pluggable field registry (`provideEavFieldRenderers`), components, directives |

## Critical: dependency injection

Projected content (`<eav-field>` inside `<eav-form>`) uses the **declaring parent's** injector — not the form component's providers.

**Always** provide on the host that owns the fields:

```typescript
import { provideEavForm, EavFormComponent, EavFieldComponent } from '@eav/angular/runtime';

@Component({
  standalone: true,
  imports: [EavFormComponent, EavFieldComponent],
  providers: provideEavForm(), // required
  template: `
    <eav-form [schema]="schema">
      <eav-field fieldName="price" [field]="schema.fields['price']" />
    </eav-form>
  `,
})
export class PricePage {
  schema = /* NgEavSchema */;
}
```

`EavEngineService` is **not** `providedIn: 'root'`. Multiple forms ⇒ multiple `provideEavForm()` hosts (or one shared host if intentional).

## Schema transform

```typescript
import { SchemaTransform } from '@eav/angular';

const { coreSchema, uiSchema, pathMaps } = new SchemaTransform({
  schemaRegistry: { LineItem: lineItemSchema }, // optional named collection refs
}).transform(authoringSchema);
```

Preserves: values, rules, validations, **visibility**, precision, collections.

## Validation

Form controls use **engine-backed** validators (same rules as `@eav/core`).  
`value > 0` is strict; schema `message` strings surface in the field UI.

## Components

- `eav-form` — outputs `formReady`, `valueChange`, `statusChange`, `submitted`
- `eav-field` — text / number / email / date / textarea / select / checkbox / computed
- `eav-collection` — add/remove/paginate rows
- `[eavVisibility]` — show/hide from engine visibility

## Maturity

Alpha: invoice demo is the reference. Expect API and styling churn before 1.0.

## License

MIT
