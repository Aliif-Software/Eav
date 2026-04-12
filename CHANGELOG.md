# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
