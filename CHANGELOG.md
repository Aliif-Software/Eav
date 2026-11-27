# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- (none yet)

---

## [0.1.0] - 2026-07-30

Release posture: **experimental**. See `docs/LIMITATIONS.md` and `docs/RELEASING.md`.

### Added

#### Core Engine
- **Ternary operator** (`?:`) support in rules and expressions
- **Unary operators** `-` (negation) and `!` (logical NOT)
- **Logical operators** `&&` and `||` with full precedence support
- **Comparison operators** `>`, `<`, `>=`, `<=`, `==`, `!=` with non-associative guard
- **Built-in functions**: `SQRT`, `POWER`, `MOD`, `CEIL`, `FLOOR`, `CONCAT`, `CONTAINS`, variadic `MIN`/`MAX`
- **`explain(path)`** diagnostic API
- **`exportState` / `importState`** (rehydrates collection structure for undo/history)
- **`EngineHistory`** undo/redo stack
- **`applyMigrations` / `renamePath` / `ensureDefault`** schema migration helpers
- **`lintSchema`** static schema linter
- **`collection-runtime`** / **`state-io`** helpers extracted from the engine
- Compiled **visibility ASTs**; validation **`value` alias** and `email` rule
- Honest release docs: `docs/LIMITATIONS.md`, `docs/RELEASING.md`, package maturity notes

#### Angular (`@eav/angular`)
- Form/field/collection components, visibility directive, Signals + OnPush
- **`provideEavForm()`** form-scoped DI (not root singleton)
- Engine-backed validators; schema transform preserves visibility + named collection refs

#### React (`@eav/react`)
- **`useEavEngine` / `useEavField`** hooks
- Minimal UI kit: **`EavForm`**, **`EavField`**

#### Tooling
- CI: typecheck, lint, format, tests, benchmarks, build, **Cypress e2e**
- Release workflow on `v*` tags (npm publish when `NPM_TOKEN` is set)
- Repository metadata → `https://github.com/abdebek/Eav`

### Fixed
- Schema transform dropped visibility; Angular `value > N` used inclusive min
- Angular package tests resolve `@eav/core` without pre-build
- Form host no longer logs every state update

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

