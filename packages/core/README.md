# @aliifsoftware/eav-core

Framework-agnostic EAV rule and expression engine for schema-driven forms.

[API Reference](../../API.md) · [Known Limitations](../../docs/LIMITATIONS.md) · [Release Guide](../../docs/RELEASING.md)

## Installation

```bash
pnpm add @aliifsoftware/eav-core
```

## Features

- Deterministic schema compilation with Tarjan cycle detection
- AST expression parser and evaluator (arithmetic, comparisons, logical, ternary, and custom functions without `eval`)
- Transactional `dispatch`, nested `batch` with savepoints, and `execute` commands with atomic rollback on error and no-op suppression
- Core-owned transactional collection row identity (`getCollectionRows`, `getCollectionRowKey`, `resolveCollectionPath`, `removeItemByKey`) preserved across rollback, undo, redo, and `importState`
- Incremental dependency-graph recomputation and wildcard collection aggregates (`SUM(items[*].lineTotal)`), including nested collections and `$parent` row scopes
- Versioned `AuthoringSchema` transformation via `SchemaTransform`
- Synchronous and asynchronous validation (`EavEngineWithValidation`, `registerValidator`, `AsyncValidationService`) with automatic epoch-based cancellation on commit, undo, redo, compile, and destroy, plus `getFieldSlice()` and `getValidationSummary()`
- `explain(path)` introspection, `exportState()` / `importState()`, atomic `EngineHistory` undo/redo with explicit migration policy, and `applyMigrations` state migration helpers
- `EavPlugin` lifecycle hooks (`init`, `onCompile`, `deriveCommands`, `afterTransaction`, `onDestroy`) with a read-only engine view
- Fixed point arithmetic for `DECIMAL` fields through `ScaledBigIntDecimalAdapter` plus BigInt-backed `roundFixed()` and `roundSignificant()` precision helpers
- Lazy `IF`, `COALESCE`, `SUM_IF`, `COUNT_IF`, `ANY`, and `ALL`, plus string and date built ins
- `lintSchema` static schema linter with visibility and value cycle detection

## Quick Start

```typescript
import {
  ArityKind,
  CommandOrigin,
  CommandType,
  EavEngine,
  EngineHistory,
} from '@aliifsoftware/eav-core';

const engine = new EavEngine();
engine.registerFunction('DOUBLE', { kind: ArityKind.Exact, count: 1 }, ([v]) => Number(v) * 2);
engine.compile({
  n: { value: 21 },
  out: { rule: 'DOUBLE(n)' },
});

const history = new EngineHistory(engine);
history.attach();

engine.dispatch({
  type: CommandType.SetValue,
  path: 'n',
  payload: 10,
  origin: CommandOrigin.User,
});
history.undo(); // restores n to 21 and out to 42
```

## Validation

Use `EavEngineWithValidation` when your schema includes `validations`:

```typescript
import { EavEngineWithValidation } from '@aliifsoftware/eav-core';

const engine = new EavEngineWithValidation();
engine.registerValidator('even', (val) => typeof val === 'number' && val % 2 === 0);

engine.compile({
  qty: {
    value: 3,
    validations: [
      { rule: 'value > 0', message: 'Must be greater than zero' },
      { rule: 'even', message: 'Must be an even number' },
    ],
  },
});

const result = engine.validateField('qty');
```

Validation rules can reference the field's path, the `value` alias, built-in validators (`required`, `requiredTrue`, `email`), or custom validators registered via `registerValidator()`. Hidden fields are skipped during validation. Every visibility rule requires an explicit `onHide` policy of `omit`, `preserve`, or `reset`.

## State Persistence & Migrations

1. Persist your schema version alongside `engine.exportState()`.
2. On load, compile the target schema, run `applyMigrations(savedState, steps, targetVersion, targetSchema)` if the saved state came from an older schema version, and call `engine.importState(migrated.state)`.
3. If a history stack is attached, call `history.migrate({ kind: 'clear' })` or `history.migrate({ kind: 'transform', transform })`. Undo and redo reject snapshots whose `schemaVersion` differs from the compiled schema.

## License

MIT
