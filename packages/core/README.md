# @eav/core

**Experimental 0.1.0** — Framework-agnostic EAV computation engine for reactive forms.

[Limitations](../../docs/LIMITATIONS.md) · [API](../../API.md) · [Releasing](../../docs/RELEASING.md)

## Install

```bash
pnpm add @eav/core
```

## What you get

- Schema compile with cycle detection (Tarjan)
- Expression language: arithmetic, comparisons, logical, ternary, functions
- Transactional `dispatch` / `batch` / `execute` with rollback
- Dependency graph + incremental recompute
- Collections with wildcard aggregates (`SUM(items[*].lineTotal)`)
- Validation (`EavEngineWithValidation`, async helpers)
- `explain`, `exportState` / `importState`
- `EngineHistory` (undo/redo), `applyMigrations` helpers
- `lintSchema` static analysis

## Minimal example

```typescript
import { EavEngine, EngineHistory } from '@eav/core';

const engine = new EavEngine();
engine.registerFunction('DOUBLE', 1, ([v]) => Number(v) * 2);
engine.compile({
  n: { value: 21 },
  out: { rule: 'DOUBLE(n)' },
});

const history = new EngineHistory(engine);
history.attach();

engine.dispatch({ type: 'SET_VALUE', path: 'n', payload: 10, origin: 'USER' });
history.undo(); // n back to 21
```

## Validation

Prefer `EavEngineWithValidation` when schema carries `validations`:

```typescript
import { EavEngineWithValidation } from '@eav/core';

const engine = new EavEngineWithValidation();
engine.compile({
  qty: {
    value: 0,
    validations: [{ rule: 'value > 0', message: 'Must be greater than zero' }],
  },
});
engine.validateField('qty'); // invalid at 0
```

Rules may use the field path or the `value` alias. Built-ins: `required`, `email`.

## Persistence pattern

1. Persist your **schema version** + authoring schema.
2. Persist `engine.exportState()`.
3. On load: compile current schema → `applyMigrations(...)` if needed → `importState`.

## Custom functions

Register **before** `compile()`. Registry freezes at compile time.

## Maturity

This package is the strongest part of the monorepo. Still **0.x**: APIs may change with changelog entries. See limitations doc before critical production use.

## License

MIT
