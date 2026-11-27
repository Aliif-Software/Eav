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

## Minimal UI

```tsx
import { EavForm, EavField } from '@eav/react';

function App() {
  return (
    <EavForm
      schema={{ price: { value: 10 }, qty: { value: 1 }, total: { rule: 'price * qty' } }}
      onSubmit={(eav) => console.log(eav.exportState())}
    >
      {(eav) => (
        <>
          <EavField engine={eav} path="price" label="Price" type="number" />
          <EavField engine={eav} path="qty" label="Qty" type="number" />
          <p>Total: {String(eav.getValue('total'))}</p>
          <button type="submit">Save</button>
        </>
      )}
    </EavForm>
  );
}
```

Unstyled by design — pair with your design system.

## Maturity

**Prototype.** Prefer `@eav/core` + your own components for serious apps; use this package to spike.

## License

MIT
