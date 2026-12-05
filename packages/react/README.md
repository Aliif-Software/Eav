# @aliifsoftware/eav-react

React hooks, form context, pluggable field renderer registry, and headless collection primitives for `@aliifsoftware/eav-core`.

[API Reference](https://github.com/Aliif-Software/Eav/blob/main/API.md) | [Known Limitations](https://github.com/Aliif-Software/Eav/blob/main/docs/LIMITATIONS.md) | [Invoice Demo](https://github.com/Aliif-Software/Eav/tree/main/apps/react/invoice-demo)

## Installation

```bash
pnpm add @aliifsoftware/eav-react @aliifsoftware/eav-core
# peerDependencies: react (^18.0.0 || ^19.0.0)
```

## Hooks (`useEavEngine`, `useEavField`, `useEavCollection`, `useEavHistory`)

```tsx
import { useEavCollection, useEavEngine, useEavField, useEavHistory } from '@aliifsoftware/eav-react';

export function PriceCalculator() {
  const eav = useEavEngine({
    price: { value: 100 },
    qty: { value: 1 },
    total: { rule: 'price * qty' },
    items: { collection: { itemSchema: { name: { value: '' } } } },
  });
  const price = useEavField(eav.engine, 'price');
  const items = useEavCollection(eav.engine, 'items');
  const history = useEavHistory(eav.engine);

  return (
    <div>
      <input
        type="number"
        value={Number(price.value ?? 0)}
        onChange={(e) => price.setValue(Number(e.target.value))}
      />
      <button type="button" onClick={() => items.append({ name: 'Line' })}>
        Add item ({items.count})
      </button>
      <button type="button" disabled={!history.canUndo} onClick={() => history.undo()}>
        Undo
      </button>
    </div>
  );
}
```

- `useEavEngine(initialSchema?, options?)` and `<EavForm options={...}>` accept `UseEavEngineOptions` (`engineOptions`, `functions`, `validators`, `plugins` alongside compile and transform options) so `EngineOptions` (`defaultPrecision`, `clock`, `timeZone`, `idGenerator`, `onTrace`) and custom extensions apply before `compile()` freezes the function registry, and expose both `engine` (`EavEngine`) and `validation` (`EavValidation`). Imperative `eav.registerFunction()` is also available before `compile()`.
- `useEavEngine()` cleans up store subscriptions through `useSyncExternalStore` and tracks engine metadata in `WeakMap`s rather than running a `useEffect` disposal hook, so bare engines GC cleanly while staying safe under React `<StrictMode>` and React 19 `<Activity mode="hidden">`. Callers registering `AsyncValidationService` or stateful external-resource plugins should dispose them in their own lifecycle hook.
- `useEavField(engineOrValidationOrApi, path, validation?)` subscribes to a field-scoped cached slice (`value`, `visible`, `validation`, `error`), so unrelated field edits produce zero extra renders in memoized consumers when passed the stable `eav.engine` or `eav.validation` instance.
- `useEavCollection(engineOrApi, path)` exposes `{ rows, count, resolveFieldPath, append, removeAt, removeByKey }` backed by core transactional row keys preserved across rollback, undo, redo, and `importState()`.
- `useEavHistory(engine?)` wraps `EngineHistory` through `useSyncExternalStore` with `canUndo`, `canRedo`, `depth`, `undo`, `redo`, `clear`, and `migrate`, with automatic subscription cleanup under React `<StrictMode>`.
- `useEngineVersion(engine)` tracks committed state versions directly from any `EavEngine` instance, with or without `useEavEngine()`.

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
- `<EavForm>` requires `onValidSubmit`. Use optional `onInvalidSubmit` to inspect `{ valid, ready, results, errorsByPath, evaluationErrors }` after a failed submit.
- `<EavField>` and `<EavCollection>` automatically consume the nearest `<EavForm>` context (or an explicit `engine` prop).
- Pass `renderers={{ number: MyNumberInput }}` to `<EavForm>` to override built-in field inputs with your own design-system components.
- Pass `textResolver` (`EavTextResolver`) to `<EavForm>` (or `<EavField>`) for reactive localized labels, hints, validation messages, and option labels via `EavTextResolverContext` (`useEavTextResolver()`).
- Import `@aliifsoftware/eav-react/styles.css` for the exported `--eav-*` design tokens. Component code uses those tokens without inline color literals.
- Cleared number inputs commit `null`. Add `COALESCE(field, 0)` in formulas that need a numeric fallback.

`<EavForm>` publishes one immutable snapshot per committed transaction through `useSyncExternalStore`. It does not mutate React context internals during render.

`<EavNode path="group"/>` renders a schema subtree recursively. `useEavHistory()` wraps `EngineHistory` with undo, redo, clear, and migrate. Component contract tests live in `tests/components.spec.tsx` and use jsdom with `@testing-library/react`.

## License

MIT
