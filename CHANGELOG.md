# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

#### Core Engine
- **Ternary operator** (`?:`) support in rules and expressions
- **Unary operators** `-` (negation) and `!` (logical NOT)
- **Logical operators** `&&` and `||` with full precedence support
- **Comparison operators** `>`, `<`, `>=`, `<=`, `==`, `!=` with non-associative guard (chains like `a > b > c` are rejected)
- **New built-in functions**: `SQRT`, `POWER`, `MOD`, `CEIL`, `FLOOR`, `CONCAT`, `CONTAINS`
- **Custom operator precedence**: Parser supports configurable precedence tables via `BinaryOperatorConfig`
- **Style guide** (`STYLE_GUIDE.md`) documenting project conventions

#### Parser & Evaluator Refactor
- **Precedence-climbing parser** replacing recursive descent for binary expressions
- **Typed `NodeEvaluatorMap`** with switch dispatch — zero casts at evaluation sites
- **`numericOperators` lookup table** for arithmetic operations
- Extracted all built-ins into `packages/core/src/core/builtins.ts`; `registry.ts` reduced from ~330 to ~80 lines

#### Angular Components
- **`EavCollectionComponent`** — paginated collection table with sticky headers, inline add/remove, and "Clear all"
- **`EavFieldComponent`** — reactive field rendering with validation, hints, computed value display, and error state styling
- **`EavFormComponent`** — form host with bidirectional engine sync
- **`EavVisibilityDirective`** — conditional field visibility based on engine rules
- **`EavEngineService`** — Angular injectable wrapper around `EavEngine` with RxJS state observables
- **`EavFormService`** — bridges Angular `FormGroup` with EAV engine state, handles collection structural diffs
- **Dark mode toggle** with localStorage persistence and semantic CSS variables

#### Invoice Demo App (`apps/angular/invoice-demo`)
- Complete invoice form with customer info, line items, computed totals, discount logic, and tax calculation
- **Finalize / Reset flow** — captures read-only snapshot, clears form, shows success banner
- **Finalized invoices history** table with pagination (page size 10)
- **Reactive validation gate** — marks all touched on finalize, auto-clears error when form becomes valid
- **Cypress E2E tests** (25 specs) covering visual regression, calculations, validation, and finalization flow

#### Testing
- 313 evaluator tests covering unary, logical, and new built-ins
- Parser tests for precedence, custom config, and non-associative comparisons
- Angular unit tests for components and services
- Visual regression tests via DOM/class/text assertions (no image snapshots)

### Changed
- **Operator precedence** now follows: `||` → `&&` → comparisons → `+`/`-` → `*`/`/` → unary `-`/`!`
- **`ParserOptions.operators`** changed from grouped arrays to `Partial<Record<ParserBinaryOperator, BinaryOperatorConfig>>`
- **Angular migration to Signals** (`computed`, `signal`, `toSignal`) with `OnPush` change detection
- **Strict typing** throughout Angular package with constants for field types and validation rules

### Fixed
- `NG0950` runtime crash in `EavVisibilityDirective` when state updates before input binding
- Validation error persisting in summary card after deleting an invalid collection item
- Field alignment stability with reserved error/hint spacing
- Trash icon vertical alignment in collection table rows when validation errors appear
- E2E test stability by skipping sample data load when `window.Cypress` is detected

---

## [0.0.1] - 2026-04-12

### Added

#### Core Engine (M1)
- `EavEngine` - Main computation engine with rule evaluation
- `InMemoryBlackboard` - Immutable state storage with snapshots
- `TransactionCoordinator` - ACID transaction semantics with rollback
- `FunctionRegistry` - Built-in functions (ABS, MIN, MAX, ROUND)
- Support for SET_VALUE, DELETE, RESET, PATCH_METADATA commands
- Plugin architecture with lifecycle hooks

#### Parser & Evaluator (M2)
- Recursive descent parser with operator precedence
- Full AST support for literals, identifiers, binary expressions, member access, function calls
- Strict type checking with no implicit coercion
- Comprehensive error codes for runtime errors

#### Dependency Graph (M3)
- Directed Acyclic Graph (DAG) for dependency tracking
- Tarjan SCC algorithm for cycle detection
- Topological sort for deterministic execution order
- Wildcard expansion support for array operations

#### Engine API & Precision (M4)
- `dispatch()` - Single command execution
- `batch()` - Atomic multi-command transactions
- `subscribe()` - Reactive change notifications
- `execute()` - Programmatic command batching
- Precision policy with STANDARD/DECIMAL/SCIENTIFIC modes

#### Angular Transform (M5)
- `NgEavSchema` to `CoreEavSchema` transformation
- Bidirectional path mapping (toCanonical, toAuthoring)
- UI metadata separation

#### Validation & Async Safety (M6)
- `EavEngineWithValidation` - Extended engine with validation support
- `AsyncValidationService` - Async validation with debounce and cancellation
- AbortController integration for race condition prevention
- Validation result channel separation

#### E2E & Release Readiness (M7)
- Comprehensive benchmark suite (14 performance tests)
- Memory leak tests for subscription cleanup
- Complex form scenarios with cascading calculations
- Async validation end-to-end tests
- Concurrent transaction handling tests

### Technical Details

- **TypeScript**: Strict mode with full type safety
- **Testing**: 246 tests passing (100% coverage of implemented features)
- **Performance**: Handles 1000+ field schemas within 500ms budget
- **Security**: No eval() or Function constructor - pure AST-based parsing
- **Transactions**: Atomic batch operations with full rollback support
- **Async Safety**: Debounced validation with request cancellation

### Architecture Principles

1. **Framework-agnostic core** - No Angular/React dependencies in core
2. **Deterministic execution** - Transaction-based with immutable snapshots
3. **Type safety** - Full TypeScript strict mode compliance
4. **Performance** - Static graph memoization, incremental edge updates
5. **Extensibility** - Plugin architecture, function registry

### Known Limitations (v0.1)

- No ternary operator (`? :`) support
- No comparison operators (`>`, `<`, `>=`, `<=`) in rules
- No dynamic array indices in rules
- No negative array indices
- Wildcard expansion requires explicit array item paths

### Migration Notes

For users upgrading from earlier versions:
- Schema format has stabilized - no breaking changes expected
- Plugin API is now finalized
- Async validation requires using `AsyncValidationService`

---

## [0.1.0-alpha] - 2026-04-01

### Added
- Initial implementation of core engine
- Basic parser and evaluator
- Transaction support
- Initial test suite

---

## Future Roadmap

### M8: React Adapter (Post-v1.0)
- React hooks (`useEavEngine`, `useEavField`)
- Schema transform reuse from Angular adapter
- Component registry adaptation

### M9: Advanced Features (Future)
- Custom function registration at runtime
- Schema versioning and migration
- DevTools integration
- Visual schema builder
