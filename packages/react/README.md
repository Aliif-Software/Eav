# @eav/react

**Experimental 0.1.0** — React hooks and a minimal UI kit for `@eav/core`.

[Limitations](../../docs/LIMITATIONS.md)

## Install

```bash
pnpm add @eav/react @eav/core
# peer: react >= 18
```

## Hooks

```tsx
import { useEavEngine, useEavField } from '@eav/react';

function Form() {
  const eav = useEavEngine({
    price: { value: 100 },
    qty: { value: 1 },
    total: { rule: 'price * qty' },
  });
  const price = useEavField(eav, 'price');

  return (
    <input
      type="number"
      value={Number(price.value ?? 0)}
      onChange={(e) => price.setValue(Number(e.target.value))}
    />
  );
}
```

## Minimal UI & Pluggable Renderers

```tsx
import { EavForm, EavField, EavCollection } from '@eav/react';

function App() {
  return (
    <EavForm
      schema={{ price: { value: 10 }, qty: { value: 1 }, total: { rule: 'price * qty' } }}
      onSubmit={(eav) => console.log(eav.exportState())}
    >
      <EavField path="price" label="Price" type="number" />
      <EavField path="qty" label="Qty" type="number" />
      <EavField path="total" label="Total" type="computed" />
      <button type="submit">Save</button>
    </EavForm>
  );
}
```

`<EavForm>` accepts either a flat `EavSchema` or a versioned `AuthoringSchema`, provides context so `<EavField>` and `<EavCollection>` do not require prop-drilling `engine={eav}`, and accepts a `renderers` map to plug in custom design-system components by field type or `ui.component`.

## Maturity

**Prototype.** Prefer `@eav/core` + your own components for serious apps; use this package to spike.

## License

MIT
