# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0-beta.2] - 2026-11-29

### Changed

- Packages now publish under the `@aliifsoftware` scope as `@aliifsoftware/eav-core`, `@aliifsoftware/eav-angular`, and `@aliifsoftware/eav-react`.
- `EngineHistory` exposes `subscribe()` and a cached `getSnapshot()`. `EavEngine` exposes `subscribeToCompiles()`.
- React hooks use `useSyncExternalStore` with no leftover fallback effects.

### Added

- Discriminated `FunctionArity` and `FunctionDefinition` types with exported const objects for names, modes, arity kinds, command types, origins, reset modes, and metadata keys.
- Lazy `IF`, `COALESCE`, `SUM_IF`, `COUNT_IF`, `ANY`, and `ALL`. String and date helpers `LEN`, `TRIM`, `MATCH`, `DATE_DIFF`, and `TODAY`.
- Fixed point arithmetic for `DECIMAL` fields through `ScaledBigIntDecimalAdapter`.
- Explicit `onHide` policies, hidden field validation skip, and visibility dependencies in the engine graph.
- `getValidationSummary()` with async validation support, and `onValidSubmit` and `onInvalidSubmit` on `<EavForm>`.
- Ancestor row scopes with `$parent` and `$index` bindings.
- Recursive `<EavNode>`, `useEavHistory`, and Angular `EavHistoryService`.
- Exported `@aliifsoftware/eav-react/styles.css` with `--eav-*` design tokens.
- Machine readable discovery files: `llms.txt`, generated `llms-full.txt`, committed `DESIGN.md`, `CITATION.cff`, `CONTRIBUTING.md`, and `SECURITY.md`. Both demo entry points now carry SEO metadata, canonical URLs, `robots.txt`, and `sitemap.xml`.

### Fixed

- Wildcard edges no longer leak between sibling groups or collection levels.
- Hidden value policies no longer leak through row aliases, compile time resets, or stale visibility state.
- Async validation retains resolved failures until the path is edited and no longer duplicates errors during submit.
- Decimal arithmetic, `ROUND`, `DATE_DIFF`, and precision checks handle edge cases consistently.
- `$parent`, `$parent2`, and nested object dependencies recompute correctly.
- Plugin derivation is bounded and read only observers see pending transaction state.
- Deferred compilation captures the correct history baseline and recompiles preserve history until an explicit migration policy.

### Breaking

- `registerFunction` now takes `(name, arity, evaluate)` only.
- `ROUND` requires two arguments.
- `EavPlugin` uses `ReadonlyEngineView`, `deriveCommands`, and a required `name`. `beforeCommand` and `EngineContext` are removed.
- `<EavForm>` no longer accepts `onSubmit`. Use `onValidSubmit` and optional `onInvalidSubmit`.
- `visibility` rules require `onHide`.
- Numeric inputs commit `null` when cleared. Arithmetic on `null` uses `EVAL_NULL_OPERAND` instead of implicit conversion.

### Added

- Discriminated `FunctionArity` and `FunctionDefinition` types with exported const objects for names, modes, and arity kinds.
- Lazy `IF`, `COALESCE`, `SUM_IF`, `COUNT_IF`, `ANY`, and `ALL`. String and date helpers `LEN`, `TRIM`, `MATCH`, `DATE_DIFF`, and `TODAY`.
- Fixed point arithmetic for `DECIMAL` fields through `ScaledBigIntDecimalAdapter`.
- Explicit `onHide` policies, hidden field validation skip, and visibility dependencies in the engine graph.
- `getValidationSummary()` with async validation support, and `onValidSubmit` and `onInvalidSubmit` on `<EavForm>`.
- Ancestor row scopes with `$parent` and `$index` bindings.
- Exported `@aliifsoftware/eav-react/styles.css` with `--eav-*` design tokens.

### Breaking

- `registerFunction` now takes `(name, arity, evaluate)` only.
- `ROUND` requires two arguments.
- `EavPlugin` uses `ReadonlyEngineView`, `deriveCommands`, and a required `name`. `beforeCommand` and `EngineContext` are removed.
- `<EavForm>` no longer accepts `onSubmit`. Use `onValidSubmit` and optional `onInvalidSubmit`.
- `visibility` rules require `onHide`.
- Numeric inputs commit `null` when cleared. Arithmetic on `null` uses `EVAL_NULL_OPERAND` instead of implicit conversion.

---

## [0.1.0] - 2026-07-30

### Added

#### `@aliifsoftware/eav-core`
- Ternary (`?:`), unary (`-`, `!`), logical (`&&`, `||`), and non-associative comparison (`>`, `<`, `>=`, `<=`, `==`, `!=`) operators in the expression parser and evaluator.
- Built-in functions: `SQRT`, `POWER`, `MOD`, `CEIL`, `FLOOR`, `CONCAT`, `CONTAINS`, and variadic `MIN` / `MAX`.
- `SchemaTransform` and `AuthoringSchema` in `@aliifsoftware/eav-core` so versioned authoring schemas (`{ version, fields }` with `ui` metadata and collection `schemaRef` entries) work across all framework adapters.
- `EavPlugin` lifecycle hooks (`onCompile`, `beforeCommand`, `afterTransaction`) for middleware, logging, and command interception.
- Pluggable named validators on `EavEngineWithValidation` via `registerValidator(name, fn)` alongside built-in `required` and `email` validators and the `value` expression alias.
- Compiled visibility AST evaluation (`evaluateVisibility()`, `isFieldVisible(path)`).
- `explain(path)` diagnostic inspection for field values, rules, dependencies, dependents, visibility, and validations.
- `exportState()` and `importState()` with `schemaVersion` stamping and automatic collection index rehydration.
- `EngineHistory` undo/redo snapshot manager.
- `applyMigrations`, `renamePath`, and `ensureDefault` schema state migration helpers with automatic schema `defaultValue` seeding for newly added fields.
- `lintSchema` static schema analysis.

#### `@aliifsoftware/eav-angular`
- Built on Angular 22 Signal Forms (`@angular/forms/signals`: `form()`, `FieldTree`, `FormRoot`, `FormField`) with standalone components (`EavFormComponent`, `EavNodeComponent`, `EavFieldComponent`, `EavFieldShellComponent`, `EavCollectionComponent`) and declarative `EavVisibilityDirective`.
- Recursive `<eav-node>` renderer and automatic full-schema rendering on `<eav-form [schema]="schema" />` based on node nesting `level`, `type` (`object`, `collection`, leaf controls, `computed`), and visibility rules.
- `EavControlBase` and strongly typed default control components pre-seeded in `EavFieldRegistryService`, extensible or overridable via `provideEavFieldRenderers()`.
- Reactive signal selectors and collection helpers on `EavEngineService` (`selectValue`, `selectNumber`, `selectString`, `collectionIndices`, `clearCollection`, `onStateChange`) and optional `[field]` schema auto-resolution on `<eav-field>` and `<eav-collection>`.
- `provideEavForm()` form-scoped dependency injection factory for multi-form isolation.
- Engine-backed Signal Form `validate()`, `hidden()`, `readonly()`, and `disabled()` rules that re-evaluate cross-field dependencies reactively on every engine state emission.

#### `@aliifsoftware/eav-react`
- `useEavEngine` and `useEavField` hooks with `<StrictMode>`-safe listener retention and validation state exposure.
- `<EavForm>` context provider supporting both flat `EavSchema` and versioned `AuthoringSchema` inputs.
- Pluggable `renderers` map on `<EavForm>` and headless `<EavCollection>` render-prop component.
- React 19 invoice demo application (`apps/react/invoice-demo`) sharing the same authoring schema as the Angular invoice demo (`apps/angular/invoice-demo`).

#### Tooling & CI
- Dual CJS (`.js`) and ESM (`.mjs`) bundle output across `@aliifsoftware/eav-core`, `@aliifsoftware/eav-angular`, and `@aliifsoftware/eav-react`, verified by `scripts/verify-pack.mjs`.
- GitHub Actions CI workflow enforcing typecheck, lint, formatting, unit tests, benchmarks, package builds, tarball verification, and Cypress E2E tests.
- Tag-triggered release workflow for automated npm publishing.

### Fixed
- Preserved field `visibility` rules and named collection `schemaRef` definitions during `SchemaTransform`.
- Removed unused inclusive-min fallback in Angular validation in favor of direct engine validation evaluation.
- Removed orphaned collection item validation states when items are removed via `removeItem`.
- Ensured `EavEngineWithValidation` updates validation state before notifying state subscribers.

---

## [0.0.1] - 2026-04-12

### Added
- Initial `@aliifsoftware/eav-core` computation engine (`EavEngine`), `InMemoryBlackboard`, `TransactionCoordinator`, and `FunctionRegistry` (`ABS`, `MIN`, `MAX`, `ROUND`, `SUM`, `COUNT`, `AVG`, `IF`).
- Recursive descent expression parser and AST evaluator with strict runtime type checking.
- Dependency graph compiler with Tarjan strongly connected components cycle detection, topological execution ordering, and collection wildcard (`[*]`) expansion.
- Transactional command execution (`dispatch`, `batch`, `execute`, `subscribe`) with `STANDARD`, `DECIMAL`, and `SCIENTIFIC` precision modes.
- `EavEngineWithValidation` and `AsyncValidationService` with `AbortController` cancellation and debounce support.
- Initial `@aliifsoftware/eav-angular` schema transformation and path mapping helpers.
- Core unit test and 1,000-field benchmark suite.
