# Known Limitations

This document outlines the technical scope and runtime constraints of the `0.1.x` release series.

## Expression Language

- **Array Indexing:** Rules cannot compute dynamic array indices at runtime (e.g. `items[i].price`). Use wildcard expressions (`items[*].lineTotal`) with aggregate functions (`SUM`, `AVG`, `COUNT`, `MIN`, `MAX`) or static indices (`items[0].price`).
- **Negative Indices:** Negative array indices are not supported.
- **Comparison Chaining:** Comparisons are non-associative; chained expressions such as `a > b > c` are rejected at compile time. Combine comparisons with logical operators (`a > b && b > c`).
- **Function Registration Order:** Custom functions must be registered on the engine before `compile()` is called. The function registry freezes at compile time so rule validation is deterministic.

## State Export, Import, and History

- **Editable vs. Computed Paths:** `importState()` restores values for editable (non-rule) fields and deletes unpopulated scalar fields so that all rule-driven fields recompute deterministically from the imported inputs.
- **Collection Rehydration:** Importing state expands collection items up to the highest index present in the snapshot and prunes indices absent from the snapshot, preserving sparse collection indices when needed.
- **Snapshot Undo/Redo:** `EngineHistory` records snapshots produced by `exportState()` and restores them via `importState()`. It is designed for interactive form undo/redo rather than persistent event-sourcing audit logs.
- **Long-Term Persistence:** Persist the schema version alongside `exportState()`. When loading state into a newer schema version, transform the state with `applyMigrations()` before passing it to `importState()`.

## Numeric Precision

- Arithmetic evaluation runs on JavaScript IEEE-754 double-precision numbers, post-processed by the field or engine `PrecisionPolicy` (`STANDARD`, `DECIMAL`, or `SCIENTIFIC` rounding). For exact integer currency math, store monetary values in minor units (cents) or apply explicit `ROUND(expr, 2)` rules.

## Angular Adapter (`@aliifsoftware/eav-angular`)

- **Angular 22 Signal Forms:** `@aliifsoftware/eav-angular` is built on `@angular/forms/signals` (`^22.0.0`).
- **Host Dependency Injection:** Projected `<eav-node>`, `<eav-field>`, and `<eav-collection>` elements resolve `EavEngineService` and `EavFormService` from their declaring parent component's injector. Always add `providers: provideEavForm()` to the host component that declares `<eav-form>`.
- **Provider Scoping:** `EavEngineService` is intentionally scoped per form rather than `providedIn: 'root'` so multiple `<eav-form>` instances can coexist on the same page. Providing `provideEavForm()` at multiple nested levels inside the same form will create separate engine instances.

## React Adapter (`@aliifsoftware/eav-react`)

- **Unstyled Primitives:** `<EavForm>`, `<EavField>`, and `<EavCollection>` provide headless or minimal markup without a bundled CSS framework. Supply custom components via the `<EavForm renderers={...}>` prop or build custom inputs directly with `useEavEngine` and `useEavField`.

## Reporting Issues

Report bugs or edge cases at [github.com/aliif-software/Eav/issues](https://github.com/aliif-software/Eav/issues).
