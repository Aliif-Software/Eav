# @aliifsoftware/eav-react

React hooks, form context, pluggable field renderer registry, and headless collection primitives for `@aliifsoftware/eav-core`.

[API Reference](../../API.md) · [Known Limitations](../../docs/LIMITATIONS.md) · [Invoice Demo](../../apps/react/invoice-demo)

## Installation

```bash
pnpm add @aliifsoftware/eav-react @aliifsoftware/eav-core
# peerDependencies: react (^18.0.0 || ^19.0.0)
```

## Hooks (`useEavEngine` & `useEavField`)

```tsx
import { useEavEngine, useEavField } from '@aliifsoftware/eav-react';

export function PriceCalculator() {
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

## Components & Pluggable Renderers

```tsx
import { EavCollection, EavField, EavForm } from '@aliifsoftware/eav-react';

export function App() {
  return (
    <EavForm
      schema={{ price: { value: 10 }, qty: { value: 1 }, total: { rule: 'price * qty' } }}
      onValidSubmit={(eav) => console.log(eav.exportState())}
    >
      <EavField path="price" label="Price" type="number" />
      <EavField path="qty" label="Qty" type="number" />
      <EavField path="total" label="Total" type="computed" />
      <button type="submit">Save</button>
    </EavForm>
  );
}
```

- `<EavForm>` accepts either a flat `EavSchema` or a versioned `AuthoringSchema` (`{ version, fields }`).
- `<EavForm>` requires `onValidSubmit`. Use optional `onInvalidSubmit` to inspect `{ valid, results, errorsByPath }` after a failed submit.
- `<EavField>` and `<EavCollection>` automatically consume the nearest `<EavForm>` context (or an explicit `engine` prop).
- Pass `renderers={{ number: MyNumberInput }}` to `<EavForm>` to override built-in field inputs with your own design-system components.
- Import `@aliifsoftware/eav-react/styles.css` for the exported `--eav-*` design tokens. Component code uses those tokens without inline color literals.
- Cleared number inputs commit `null`. Add `COALESCE(field, 0)` in formulas that need a numeric fallback.

`<EavForm>` publishes one immutable snapshot per committed transaction through `useSyncExternalStore`. It does not mutate React context internals during render.

`<EavNode path="group"/>` renders a schema subtree recursively. `useEavHistory()` wraps `EngineHistory` with undo, redo, clear, and migrate. Component contract tests live in `tests/components.spec.tsx` and use jsdom with `@testing-library/react`.

## License

MIT
