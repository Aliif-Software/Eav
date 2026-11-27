# Known limitations (v0.1.0)

This release is **experimental**. The core engine is the most mature surface; adapters and history are useful but not “finance-grade” yet.

## Stability

| Surface | Maturity | Notes |
|---------|----------|--------|
| `@eav/core` compile / dispatch / batch / rules | **Alpha → Beta** | Strong tests; expect occasional API polish |
| Validation (`EavEngineWithValidation`, async) | **Alpha** | Expression + required/email solid; async needs real remote usage |
| Collections / wildcards | **Alpha** | Works for invoice-style forms; sparse indices edge cases exist |
| `EngineHistory` undo/redo | **Experimental** | Snapshot-based; best for value edits; structural undo is best-effort |
| Schema migrations | **Experimental** | Helpers only — you author the migration functions |
| `@eav/angular` | **Alpha** | Demo-proven; DI host requirements are strict |
| `@eav/react` | **Prototype** | Hooks solid; UI kit is minimal unstyled |

## Language / rules

- No dynamic array indices in rules (use wildcards `items[*].x` for aggregates).
- No negative indices.
- Custom functions must be registered **before** `compile()` (registry freezes).
- Comparison chains like `a > b > c` are rejected (non-associative).

## Engine / state

- `importState` writes **non-rule** (editable) paths and restores or deletes unpopulated scalar fields; computed fields recompute.
- Collection rehydrate grows indices up to the max present in state and prunes absent indices so sparse indices are preserved.
- Full schema+graph snapshot is not versioned for long-term persistence — persist **schema version + `exportState()`**, migrate, recompile, import.

## Angular adapter

- Projected `eav-field` / directives resolve DI from the **declaring parent**. Always `providers: provideEavForm()` on that host.
- Two provider scopes ⇒ two engines (silent wrong totals). Prefer one host per form.
- Field UI types beyond text/number/email/date/textarea/select/checkbox need custom components.

## React adapter

- No design-system styling; bring your own CSS.
- No collection table component yet — use core `appendItem` / `removeItem` + your UI.

## What we will not claim in 0.1

- Semver-stable public API forever
- Multi-user collab / CRDT forms
- Visual schema builder
- Certified decimal money arithmetic (precision modes exist; not a bank ledger)

## Reporting issues

https://github.com/abdebek/Eav/issues
