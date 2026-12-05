# API Reference

## `@aliifsoftware/eav-core`

### `EavEngine`

Computation engine for rule compilation, dependency tracking, and transactional state updates.

```typescript
class EavEngine implements IEavEngine, IExecutionEngine {
  constructor(options?: EngineOptions)

  registerFunction(
    name: string,
    arity: FunctionArity,
    evaluate: FunctionCallback,
    options?: FunctionRegistrationOptions,
  ): void
  compile(schema: EavSchema | AuthoringSchema, options?: CompileOptions & SchemaTransformOptions): void
  dispatch(command: ActionCommand): ChangeSet
  batch(fn: (dispatch: (cmd: ActionCommand) => void) => void): ChangeSet
  execute(commands: ActionCommand[]): ChangeSet
  preview(commands: ActionCommand[]): ChangeSet
  subscribe(listener: (cs: ChangeSet) => void): () => void
  registerPlugin(plugin: EavPlugin): void
  destroy(): void

  getBlackboard(): ReadonlyBlackboard
  getSchema(): EavSchema
  getSchemaRevision(): number
  getSchemaVersion(): string | undefined
  getFunctionRegistry(): IFunctionRegistryView
  isCompiled(): boolean
  isInTransaction(): boolean
  isEmitting(): boolean
  evaluateVisibility(): Record<string, boolean>
  isFieldVisible(path: string): boolean
  appendItem(collectionPath: string, overrides?: Record<string, EngineValue>): ChangeSet
  removeItem(collectionPath: string, index: number): ChangeSet
  removeItemByKey(collectionPath: string, rowKey: string): ChangeSet
  getCollectionRows(collectionPath: string): readonly CollectionRowEntry[]
  getCollectionRowKey(collectionPath: string, index: number): string | undefined
  resolveCollectionPath(collectionPath: string, rowKey: string, fieldName: string): string
  explain(path: string): FieldExplanation
  exportCollectionRows(): Record<string, readonly CollectionRowEntry[]>
  exportState(): ExportedEngineState
  importState(state: ExportedEngineState, options?: ImportStateOptions): ChangeSet
}

interface EngineLogger {
  warn?(message: string): void;
  error?(message: string, error?: unknown): void;
}

interface EngineOptions {
  readonly blackboard?: IBlackboard;
  readonly registry?: IFunctionRegistry;
  readonly maxReentrantQueueDepth?: number;
  readonly maxDerivationPasses?: number;
  readonly maxHiddenResetPasses?: number;
  readonly maxCollectionRows?: number;
  readonly maxTotalCollectionRows?: number;
  readonly maxCollectionIndex?: number;
  readonly maxDerivedCommands?: number;
  readonly defaultPrecision?: PrecisionMode;
  readonly clock?: () => number;
  readonly timeZone?: string;
  readonly idGenerator?: () => string;
  readonly onTrace?: (event: EvaluationTraceEvent) => void;
  readonly logger?: EngineLogger;
}

interface FunctionRegistrationOptions {
  readonly pure?: boolean;
}
```

Custom functions must be registered before calling `compile()`. `FunctionArity` is a discriminated union with `exact`, `range`, and `variadic` variants. Use the exported `ArityKind`, `FunctionMode`, `FunctionName`, `TimeZone`, `DateConstant`, `EvalPhase`, and `SchemaLintCode` constants instead of raw strings.

- `EngineOptions.defaultPrecision` sets the engine-wide default `PrecisionMode` (`PrecisionMode.Standard` or `PrecisionMode.Decimal`) for fields without an explicit `field.precision` (for example `PrecisionMode.Decimal` for financial schemas). Individual fields can still override with explicit `field.precision`. Unannotated rule fields (`field.precision === undefined`) automatically promote to `PrecisionMode.Decimal` when any direct, transitive, or wildcard dependency resolves to `PrecisionMode.Decimal`, while honoring explicit `PrecisionMode.Standard` opt-outs. Wildcard promotion scans all matching concrete rows for unannotated rule or overridden columns (independent of declaration order) and falls back to the nearest concrete collection's `itemSchema` before the normalized root template when no concrete rows match. `EavEngine.getSchemaRevision()` returns a counter incremented on every schema entry change (used by adapters for zero-clone schema caching), and `EavEngine.exportCollectionRows()` returns current transactional row key mappings without cloning blackboard values.
- `EngineOptions.clock` defaults to `() => Date.now()`. `EngineOptions.timeZone` defaults to `TimeZone.Utc` (`UTC`) and is validated as an IANA time zone at construction (invalid zones throw `EavProtocolError` with `ErrorCode.InvalidTimeZone`). `EngineOptions.idGenerator` overrides transaction ID generation. Given identical schemas, initial states, command sequences, fixed `clock`, `timeZone`, and `idGenerator`, and custom functions that return identical outputs for identical inputs, two engines produce deeply identical `ChangeSet` values and `exportState()` snapshots. Injecting `clock` and `idGenerator` does not control external state read by custom `pure: false` functions.
- `FunctionRegistrationOptions.pure` (and `FunctionDefinition.pure` / `EavFunctionRegistration.pure`) defaults to `true`. Built-in `TODAY` is marked `pure: false`. `pure` is an author-declared static-analysis contract indicating whether a function depends on hidden external or contextual state; the engine trusts the declaration and does not alter runtime scheduling, dependency tracking, or caching based on `pure`.
- `EngineOptions.onTrace` is an opt-in per-transaction profiling callback. `durationMs` uses wall-clock `performance.now()` (not `EngineOptions.clock`), and `onTrace` never mutates state or affects `ChangeSet` equality. When omitted, tracing performs zero allocations and zero timing calls.
- `EngineOptions.logger` defaults to `console` and routes internal warnings and non-fatal listener or trace error logs across `EavEngine` and `EavValidation` (pass `{}` for silent logging). `EngineOptions.blackboard` and `EngineOptions.registry` override the default `InMemoryBlackboard` and per-engine `FunctionRegistry.createWithBuiltins()`.
- `preview(commands)` evaluates `commands` inside an isolated transaction frame (including plugin `deriveCommands`, dependent recomputation, `HiddenValueBehavior.Reset` cascades, and incremental `visibilityChanges`), returns the resulting `ChangeSet`, and rolls back completely without writing to the blackboard, mutating `visibilityCache` or `rowKeySeq`, consuming `idGenerator`, notifying subscribers or `EngineHistory`, invoking `afterTransaction` or `onTrace`, or cancelling in-flight async validations. Calling `preview()` during `emit()` throws `EavProtocolError` with `ErrorCode.ReentrantTransaction`, and calling it inside an active transaction throws `ErrorCode.TransactionAlreadyActive`.
- `compile(schema, options?)` validates authoring transforms and schema metadata before mutating engine state and restores the prior compiled state, values, visibility snapshot, and `schemaVersion` if recompilation throws.
- `importState(state, options?)` rejects differing defined `schemaVersion` values with `ErrorCode.SchemaVersionMismatch` unless `options?.allowSchemaVersionMismatch === true` is passed, ensures missing collection rows exist, prunes excess rows (including empty-`itemSchema` rows), restores editable values from `state.values`, resets or deletes absent non-rule scalar and surviving collection row fields using schema defaults, recomputes dependents, and restores collection `rowKeys`.

### `EavValidation`

Composed validation runtime that attaches to any `EavEngine` (`new EavValidation(engine)`), providing synchronous field validation, pluggable named validators, the `value` expression alias, async validation merging, and cached per-field slices without subclassing `EavEngine`.

```typescript
class EavValidation {
  readonly engine: EavEngine;
  constructor(engine: EavEngine);
  registerValidator(name: string, validate: CustomValidatorFn): void
  hasValidator(name: string): boolean
  validateField(path: string): ValidationResult
  validateFieldValue(path: string, value: EngineValue): ValidationResult
  validateAll(): readonly ValidationResult[]
  validatePaths(paths: readonly string[]): readonly ValidationResult[]
  validateSubtree(prefix: string): readonly ValidationResult[]
  setAsyncValidationSource(source: AsyncValidationSource | null): void
  clearAsyncValidationSource(source: AsyncValidationSource): void
  getValidationResults(): readonly ValidationResult[]
  getValidationSummary(): Promise<ValidationSummary>
  getValidationState(path: string): ValidationResult | undefined
  getFieldSlice(path: string): FieldSlice
  subscribeToValidations(listener: (results: readonly ValidationResult[]) => void): () => void
  notifyValidationListeners(): void
  destroy(): void
}
```

Validation rule forms:

| Rule | Behavior |
|------|----------|
| `required` | Built-in validator that accepts `0` and `false` and rejects `null`, `undefined`, and `''` |
| `requiredTrue` | Built-in validator that accepts only `true`, for consent checkboxes |
| `email` | Built-in validator checking email format when non-empty |
| Custom named validator | Registered via `registerValidator('iban', (value, ctx) => boolean)` where `ctx` is `{ path, engine }` |
| Expression | Any valid EAV expression where `value` aliases the field under validation (e.g. `value > 0`) |

`validateField()` and `validateAll()` skip hidden paths. Synchronous validation outcomes are cached per field and deeply frozen along with all returned `ValidationResult`, `ValidationSummary`, `FieldSlice`, and `AsyncValidationService.getResolvedResults()` snapshots so callers cannot mutate cached readiness state. Cached entries are invalidated incrementally on dependency, visibility, and wildcard edits, while validation rules referencing `pure: false` functions (such as `TODAY()`) bypass the synchronous cache so direct `validateField()` and `validateAll()` calls always read current runtime state. Named custom JS validators registered with `registerValidator()` re-evaluate when their owning field or its visibility dependencies change, whereas cross-field rules should be written as expression rules so dependencies are tracked automatically. `getValidationResults()` merges synchronous results with resolved async results and returns the same list used by React `validations`. `getValidationSummary()` awaits in-flight async validators and returns `{ valid, ready, results, errorsByPath, evaluationErrors }`, where `evaluationErrors` contains active visible blackboard error nodes and `ready` is `engine.isCompiled() && valid && Object.keys(evaluationErrors).length === 0`. An `AsyncValidationSource` implements `waitForPending()` and `getResolvedResults()`.

### `SchemaTransform` & `AuthoringSchema`

Transforms a versioned authoring schema (`{ version, fields }`, including optional `ui` metadata and collection `schemaRef` definitions) into a flat `EavSchema`, `UiSchema`, and bidirectional `PathMap`.

```typescript
const { coreSchema, uiSchema, pathMaps } = new SchemaTransform({
  schemaRegistry: { LineItem: lineItemSchema },
}).transform(authoringSchema);
```

`EavEngine.compile()` also accepts an `AuthoringSchema` directly and records its `version` for `getSchemaVersion()` and `exportState()`.

Parser number literals support decimal and scientific notation (`1e6`, `1E-3`, `2.5e+4`) and reject malformed exponents (`1e`, `1e+`, `1e2.5`). Collections support recursive parent removal (deleting all materialized descendant fields and nested row keys with atomic rollback) as well as wildcard error propagation (an errored collection item propagates `EvalError` with `dependencyPath` and `dependencyChain` through wildcard aggregates such as `SUM(items[*].lineTotal)`).

Nested object fields inside a collection item schema are flattened into dotted paths. Collections can be nested inside collection item schemas, and wildcard paths normalize every index segment. Rules in a nested row can read ancestor values through `$parent.field` and `$index`. `$parent.field` is canonicalized to the enclosing concrete row path, so edits to the parent row recompute child rules. Both compile validation (`validateSchemaDefinition()`) and `lintSchema()` accept `$parent`, `$index`, and `$item` runtime bindings, including pre-materialized items in flat schemas. See `packages/core/tests/schema-transform.spec.ts`, `packages/core/tests/nested-collections.spec.ts`, and `packages/core/tests/visibility-runtime.spec.ts` for regression coverage.

### `AsyncValidationService`

Constructed with `new AsyncValidationService(validation, options?)` (`{ debounceMs?: number; timeoutMs?: number }`), managing debounced asynchronous field validators with automatic `AbortController` cancellation on superseding edits, hidden transitions, compile, and destroy, plus a service-level execution timeout (`timeoutMs`, defaulting to `EngineLimit.AsyncValidationTimeoutMs` = `5000`, or `0` to disable; excluding `debounceMs`). Timed-out requests run through a single finalization path that aborts `AbortController`, records an `'Async validation timed out'` failure result once so `validateAsync()` and `getValidationSummary()` settle cleanly, and discards any late completion or throw. The latest resolved result for each path is retained until that path is edited again, so submit gating still sees async failures.

### `lintSchema(schema, options?)`

```typescript
interface SchemaLintOptions {
  readonly registry?: IFunctionRegistryView;
  readonly defaultPrecision?: PrecisionMode;
}

function lintSchema(schema: EavSchema, options?: SchemaLintOptions): SchemaLintResult;
```

Emits `SchemaLintCode.ImpureFunctionCall` warnings for calls to `TODAY()` or custom `pure: false` functions, `SchemaLintCode.NonDecimalRound` warnings when `ROUND(...)` is called on rules whose effective precision (`field.precision ?? options?.defaultPrecision`) is not `PrecisionMode.Decimal`, `SchemaLintCode.RedundantFieldValue` warnings when a field defines both `value` and `rule`, and `SchemaLintCode.InvalidCollectionField` errors when a `collection` field defines `value` or `rule`.

Performs static analysis on an `EavSchema` without requiring engine compilation. Checks empty rules, syntax errors, undefined dependencies, value and visibility dependency cycles, unused computed fields, and calls to functions declared with `pure: false` across calculation rules, visibility rules, validation expressions, and nested `collection.itemSchema` definitions (including lazy branches such as `IF` and `COALESCE`).

When `options.registry` is omitted, `lintSchema()` resolves functions against `FunctionRegistry.createWithBuiltins()` and will not see custom functions registered on an engine instance. Calls to impure functions emit a `warning` issue with `SchemaLintCode.ImpureFunctionCall` (`IMPURE_FUNCTION_CALL`), deduplicated by function name within each expression AST.

```typescript
import { ArityKind, EavEngine, lintSchema } from '@aliifsoftware/eav-core';

const engine = new EavEngine();
engine.registerFunction('NEXT_SEQ', { kind: ArityKind.Exact, count: 0 }, () => 1, { pure: false });

const result = lintSchema(
  { seq: { rule: 'NEXT_SEQ()' } },
  { registry: engine.getFunctionRegistry() },
);
```

### `IDependencyGraph`

```typescript
interface IDependencyGraph {
  register(target: string, dependencies: string[]): void;
  unregister(target: string): void;
  getExecutionPlan(changedPaths: string[]): string[];
  resetDynamic(): void;
  hasPath(path: string): boolean;
  getDependencies(path: string): string[];
  getDependents(path: string): string[];
}
```

`DependencyGraph` maintains incremental static and ref-counted dynamic reverse edges and executes index-pointer Kahn topological sorting over only affected nodes and edges. `EavEngine.explain(path)` reads `getDependents(path)` directly.

### `EngineHistory` & Migrations

```typescript
import {
  EngineHistory,
  MigrationPolicyKind,
  applyMigrations,
  ensureDefault,
  renamePath,
} from '@aliifsoftware/eav-core';

const history = new EngineHistory(engine);
history.attach();
history.undo();
history.redo();

// After a schema version change, handle recorded snapshots explicitly.
history.migrate({
  kind: MigrationPolicyKind.Transform,
  transform: (state) => applyMigrationToState(state),
});

const unsubscribe = history.subscribe(() => console.log(history.getSnapshot()));

const migrated = applyMigrations(
  state,
   [
    { from: '1.0', to: '2.0', migrate: (s) => renamePath(s, 'oldPrice', 'price') },
  ],
  '2.0',
  targetSchema,
);
engine.importState(migrated.state);
```

---

## Core Types

### `EavField`

```typescript
interface EavField {
  value?: EngineValue;
  rule?: string;
  precision?: PrecisionMode;
  validations?: FieldValidationRule[];
  visibility?: { rule: string; onHide: HiddenValueBehavior };
  collection?: { itemSchema: Record<string, EavField> };
}
```

`HiddenValueBehavior` is one of `omit`, `preserve`, or `reset`. With `omit`, hidden fields read as `null` in formulas while the raw value stays stored. With `reset`, the visible to hidden transition commits `null`.

### `ActionCommand`

```typescript
type ActionCommand =
  | SetValueCommand      // SET_VALUE
  | DeleteCommand        // DELETE
  | ResetCommand         // RESET
  | PatchMetadataCommand // PATCH_METADATA
  | AppendItemCommand    // APPEND_ITEM
  | RemoveItemCommand;   // REMOVE_ITEM
```

Every command entering `dispatch()`, `execute()`, `batch()`, `preview()`, or plugin `deriveCommands` is validated at runtime. Unknown command types, blank paths, invalid origins, non-finite numbers, sparse arrays, non-`EngineValue` payloads, invalid `RESET` or `REMOVE_ITEM` arguments, `SET_VALUE`, `DELETE`, or path-scoped `RESET` targeting undeclared paths or collection roots, and `PATCH_METADATA` adding `value` or `rule` to a collection root throw `EavProtocolError` with `ErrorCode.InvalidCommand`. Direct `SET_VALUE`, `DELETE`, and path-scoped `RESET` commands targeting a computed (rule-bearing) field throw `EavProtocolError` with `ErrorCode.ReadOnlyComputedField`. Update computed fields through their inputs, reset an enclosing subtree with `ResetScope.Subtree`, or modify/clear the rule with `PATCH_METADATA`.

### `ChangeSet`, `EvalError`, and `EvaluationTraceEvent`

```typescript
interface EvalError {
  code: ErrorCode;
  message: string;
  path?: string;
  dependencyPath?: string;
  phase?: EvalPhase;
  rowKey?: string;
  dependencyChain?: readonly string[];
}

interface ChangeSet {
  transactionId: string;
  timestamp: number;
  changes: Record<string, EngineValue>;
  errors: Record<string, EvalError>;
  deletedPaths: string[];
  visibilityChanges: Record<string, boolean>;
}

interface EvaluationTraceEvent {
  readonly transactionId: string;
  readonly triggeredPaths: readonly string[];
  readonly executionPlan: readonly string[];
  readonly evaluatedPaths: readonly string[];
  readonly skippedNoOpCount: number;
  readonly durationMs: number;
  readonly visibilityErrors?: readonly EvalError[];
}
```

`EvalError.path` consistently holds the owning field path matching `ChangeSet.errors[path]`. Failing identifier, property, index, or callee references produced by the evaluator are recorded on `EvalError.dependencyPath`. `EvalPhase` defines `compile`, `visibility`, `evaluate`, and `derive`. When a field belongs to a collection row, `EvalError.rowKey` holds its innermost row key, and `dependencyChain` traces upstream propagation. Visibility errors remain non-throwing (`false`) and are reported on `EvaluationTraceEvent.visibilityErrors` when `onTrace` is active.

### `FieldExplanation` & `ExportedEngineState`

```typescript
interface FieldExplanation {
  path: string;
  exists: boolean;
  value?: EngineValue;
  error?: EvalError;
  rule?: string;
  dependencies: string[];
  dependents: string[];
  visibilityRule?: string;
  visible: boolean;
  validations: FieldValidationRule[];
}

interface ExportedEngineState {
  version: 1;
  schemaVersion?: string;
  values: Record<string, EngineValue>;
  errors: Record<string, EvalError>;
  rowKeys?: Record<string, readonly CollectionRowEntry[]>;
}
```

### `EavPlugin`

```typescript
interface ReadonlyEngineView {
  readonly isCompiled: boolean;
  getValue(path: string): ValueNode | undefined;
  isFieldVisible(path: string): boolean;
  explain(path: string): FieldExplanation;
}

interface EavPlugin {
  readonly name: string;
  init(view: ReadonlyEngineView): void;
  onCompile?(schema: EavSchema, view: ReadonlyEngineView): void;
  deriveCommands?(command: ActionCommand, view: ReadonlyEngineView): readonly ActionCommand[];
  afterTransaction?(changeSet: ChangeSet, view: ReadonlyEngineView): void;
  onDestroy(): void;
}
```

`deriveCommands` is the only mutation channel for a plugin. It runs inside the transaction and stops with `MAX_DERIVATION_PASSES_EXCEEDED` after `maxDerivationPasses` passes (default 10) or `EAV_MAX_DERIVED_COMMANDS_EXCEEDED` once cumulative derived commands in the transaction or `preview()` exceed `maxDerivedCommands` (default 256). `afterTransaction` is read-only and skipped on no-op commits. Re-entrant `dispatch()` during `emit()` queues in bounded FIFO order (up to `maxReentrantQueueDepth`, default 64); exceeding the bound or calling `batch()`, `execute()`, `compile()`, `importState()`, `removeItemByKey()`, `undo()`, or `redo()` during `emit()` throws `EavProtocolError` with `REENTRANT_TRANSACTION`.

Collections enforce `maxCollectionRows` (default `EngineLimit.MaxCollectionRows` = `100_000`), `maxTotalCollectionRows` (default `EngineLimit.MaxTotalCollectionRows` = `100_000`), and `maxCollectionIndex` (default `EngineLimit.MaxCollectionIndex` = `1_000_000`) across `compile()`, `AppendItem`, and `importState()`, rejecting overflows with `ErrorCode.CollectionLimitExceeded`. These defaults are compatibility ceilings; untrusted or public-facing endpoints must configure tighter bounds via `EngineOptions`.

---

## Built-in Functions

| Function | Arity | Description |
|----------|-------|-------------|
| `ABS` | 1 | Absolute value |
| `MIN` / `MAX` | Variadic (1+) | Minimum or maximum numeric value across arguments or collection wildcards. `null` operands are skipped and an all-null set returns `null` |
| `ROUND` | 2 | Round a number to an integer digit count between `-15` and `15`, with halves away from zero |
| `SUM` / `COUNT` / `AVG` | Variadic (1+) | Sum, count, or average across arguments or collection wildcards. `null` operands are skipped |
| `IF` | 3 | Lazy conditional branch `IF(condition, whenTrue, whenFalse)`. Both `IF` and ternary `cond ? a : b` require a boolean condition (`EVAL_TYPE_MISMATCH` otherwise) |
| `COALESCE` / `IS_NULL` | Variadic / 1 | Lazy first non-null value, and null check |
| `SUM_IF` / `COUNT_IF` / `ANY` / `ALL` | 2 or 3 | Lazy filtered aggregates that bind `$item` from an array |
| `TEXT` / `UPPER` / `LOWER` | 1 | Converts a finite `number`, `boolean`, or `string` to `string` (`TEXT`, rejecting `null` and arrays with `EVAL_TYPE_MISMATCH`), and uppercases or lowercases a `string` |
| `LEN` / `TRIM` / `MATCH` | 1, 1, 2 | String length, trimming, and regular expression match |
| `DATE_DIFF` / `DATE_ADD` / `TODAY` | 2, 2, 0 | Day difference between UTC ISO dates, adding integer days to a UTC ISO `YYYY-MM-DD` date (`DATE_ADD`), and today as `YYYY-MM-DD` formatted from `EngineOptions.clock` in `EngineOptions.timeZone` (default `TimeZone.Utc`, `UTC`). `TODAY` is marked `pure: false` and reads the configured clock whenever an expression containing it is evaluated without subscribing to wall-clock changes |
| `SQRT` / `POWER` / `MOD` / `CEIL` / `FLOOR` | 1 or 2 | Standard math operations |
| `CONCAT` / `CONTAINS` | Variadic / 2 | String concatenation and substring/array membership check |

Numeric operators and ordered comparisons fail with `EVAL_NULL_OPERAND` on `null`. Equality (`==`, `!=`) works with `null` against any value while rejecting non-null cross-type comparisons with `EVAL_TYPE_MISMATCH`. Logical `&&` and `||` short-circuit lazily after verifying the left operand is a boolean (`false && rhs` returns `false` and `true || rhs` returns `true` without evaluating `rhs`; dependency tracking still includes both sides). Any node producing `NaN` or `Infinity` fails with `EVAL_NUMERIC_OVERFLOW`. Expression nesting deeper than `MAX_EXPRESSION_DEPTH` fails with `PARSE_MAX_DEPTH_EXCEEDED`.

Fields with `precision: DECIMAL` use `ScaledBigIntDecimalAdapter`. Other fields use `Ieee754Adapter`. Both implement `NumericAdapter`.

The decimal adapter performs fixed-point arithmetic using six decimal places in `BigInt` intermediates (`EngineLimit.ScaledDecimalPlaces = 6`) with half-away-from-zero rounding on division and decimal scaling. It enforces `EngineLimit.MaxDecimalMagnitude` (`1e9`, `MAX_SCALED_BIGINT = 1_000_000_000n * 1_000_000n`) on all inputs, intermediate results (`mul`, `div`, `add`, `sub`, `SUM`, `AVG`), and scaled conversions so values stay safely within `Number.MAX_SAFE_INTEGER`. Any input or intermediate exceeding `1e9` returns `NaN` from the adapter and surfaces `ErrorCode.EvalNumericOverflow` in `Evaluator`. Values returned to callers are JavaScript `number`s (IEEE-754 double precision, up to 15 significant digits total, exact to six decimals up to `1e9`). Keep values requiring wider range or exact arbitrary precision as strings or scaled integers in application storage.

`CONTAINS(haystack, needle)` accepts a string haystack with a string needle for substring checks, and an array haystack with a value for membership. A string haystack with a non-string needle fails with `EVAL_TYPE_MISMATCH`.

---

## `@aliifsoftware/eav-angular`

Built on Angular 22 Signal Forms (`@angular/forms/signals`: `form()`, `FieldTree`, `FormRoot`, `FormField`). Published with Angular partial Ivy compilation (`ngc` `compilationMode: "partial"`) for AOT consumers while keeping the root (`.`) and `./schema-transform` entrypoints free of `@angular/*` runtime imports.

### Entrypoints

- `@aliifsoftware/eav-angular`: Schema transform types and `SchemaTransform` re-exports
- `@aliifsoftware/eav-angular/runtime`: Signal Form services (`EavFormService`, `EavEngineService`, `EavHistoryService`, `EavFieldRegistryService`), components (`EavFormComponent`, `EavNodeComponent`, `EavFieldComponent`, `EavFieldShellComponent`, `EavCollectionComponent`), `EavControlBase` and typed control components, `EavVisibilityDirective`, `EAV_SCHEMA`, `EAV_COMPILE_OPTIONS`, `EAV_ENGINE_OPTIONS`, `EAV_FUNCTIONS`, `EAV_VALIDATORS`, `EAV_PLUGINS`, `EAV_TEXT_RESOLVER`, `provideEavForm()`, `provideEavEngine()`, `provideEavEngineOptions()`, `provideEavHistory()`, `provideEavFunctions()`, `provideEavValidators()`, `provideEavPlugins()`, `provideEavFieldRenderers()`, and `provideEavTextResolver()`

### `EavEngineService` Selectors & Helpers

```typescript
type EavPathSource = string | Signal<string> | (() => string);

class EavEngineService {
  readonly state: WritableSignal<Record<string, unknown>>;
  readonly validations: WritableSignal<readonly ValidationResult[]>;
  readonly version: WritableSignal<number>;

  registerFunction(
    name: string,
    arity: FunctionArity,
    evaluate: FunctionCallback,
    options?: FunctionRegistrationOptions,
  ): void;
  registerValidator(name: string, validate: CustomValidatorFn): void;
  registerPlugin(plugin: EavPlugin): void;
  getUiSchema(): Readonly<AuthoringSchema> | undefined;
  getCachedSchema(): Readonly<EavSchema>;
  resolveUiField(path: string): Readonly<AuthoringField> | undefined;
  selectValue(path: EavPathSource): Signal<EngineValue | undefined>;
  selectNumber(path: EavPathSource, fallback?: number): Signal<number>;
  selectString(path: EavPathSource, fallback?: string): Signal<string>;
  selectBoolean(path: EavPathSource, fallback?: boolean): Signal<boolean>;
  selectFieldSlice(path: EavPathSource): Signal<FieldSlice>;
  getValidationResults(): readonly ValidationResult[];
  getValidationSummary(): Promise<ValidationSummary> | null;
  getEngine(): EavEngine | null;
  getValidation(): EavValidation | null;
  collectionIndices(collectionPath: string): number[];
  collectionRowKeys(collectionPath: string): Signal<readonly string[]>;
  rowKeyAt(collectionPath: string, index: number): string | undefined;
  fieldPathForRowKey(collectionPath: string, rowKey: string, prop: string): string;
  removeByKey(collectionPath: string, rowKey: string): void;
  clearCollection(collectionPath: string): void;
  onStateChange(listener: () => void): () => void;
  onCompile(listener: () => void): () => void;
  // plus compile, dispatch, setValue, batch, appendItem, removeItem, explain, exportState, importState
}
```

### `EavFormService` (Signal Forms Bridge)

```typescript
type EavFormValue = string | number | boolean | null;
type EavFormModel = Record<string, EavFormValue>;
type EavSignalForm = FieldTree<EavFormModel>;
type EavSignalField = FieldTree<EavFormValue, string>;

class EavFormService {
  readonly value: Signal<EavFormModel>;
  readonly status: Signal<'VALID' | 'INVALID' | 'PENDING' | 'DISABLED'>;
  readonly valid: Signal<boolean>;
  readonly invalid: Signal<boolean>;

  createForm(schema: NgEavSchema): EavSignalForm;
  getForm(): EavSignalForm | null;
  getField(canonicalPath: string): EavSignalField | null;
  getStringField(canonicalPath: string): Field<string, string> | null;
  getNumberField(canonicalPath: string): Field<number | null, string> | null;
  getBooleanField(canonicalPath: string): Field<boolean, string> | null;
  hasField(canonicalPath: string): boolean;
  resolveField(canonicalPath: string): NgEavField | undefined;
  markAllTouched(): void;
  setReadonly(isReadonly: boolean): void;
  setDisabled(isDisabled: boolean): void;
}
```

`EavFormService` reads `EavEngineService.getCachedSchema()` to avoid deep-cloning the core schema on keystrokes and validation passes, and evaluates `validateFieldValue()` at most once per field across multiple expression or custom rules.

### `EavHistoryService`

`EavHistoryService` is form scoped through `provideEavForm()` or `provideEavHistory()` (for headless `provideEavEngine()` setups). It wraps `EngineHistory` with `attach`, `canUndo`, `canRedo`, `undo`, `redo`, `clear`, `depth`, and `migrate`. It reattaches when the form engine is recompiled. It can also be constructed outside an injection context with `new EavHistoryService(engineService)`. In both cases it listens for compile and state changes at construction time, so it attaches as soon as `compile()` runs without an explicit `attach()` call. Core preserves exact collection row keys across `undo()`, `redo()`, `applyMigrations()`, and `importState()`.

### Dependency Injection, Domain Extensions, i18n, & Custom Field Renderers

Provide `provideEavForm()` on the host component that declares `<eav-form>`, or `provideEavEngine(schema, options)` with `provideEavHistory()` for custom design-system UIs. Pass `EngineOptions` (`defaultPrecision`, `clock`, `timeZone`, `idGenerator`, `onTrace`) via `provideEavEngineOptions(engineOptions)` or `options.engineOptions` on `provideEavEngine()` / `EavEngineService.compile()`. Adapter provider helpers use `useFactory` so they work in both Angular 22 AOT apps (via partial Ivy linking) and plain Vitest or Node environments without the Angular Linker. Multi-provider helpers register custom domain functions, validators, and plugins before `compile()` freezes the function registry. Provide `provideEavTextResolver()` with a plain object or signal-backed injectable service to localize labels, hints, errors, and option labels reactively:

```typescript
@Component({
  providers: [
    ...provideEavEngine(domainSchema, {
      schemaVersion: '1.2.0',
      engineOptions: { defaultPrecision: PrecisionMode.Decimal },
    }),
    provideEavHistory(),
    provideEavFunctions(domainFunctions),
    provideEavValidators(domainValidators),
    provideEavPlugins(domainPlugins),
    provideEavTextResolver(AppI18nService),
    ...provideEavFieldRenderers({ currency: CurrencyFieldComponent }),
  ],
  template: `<eav-form [schema]="schema" />`,
})
```

### Components & Directives

- `eav-form`: Form host (`FormRoot`); auto-renders the full schema tree via `<eav-node>` when no custom layout is projected, compiles in `ngOnInit` / `ngOnChanges`, gates `submitted` on `ValidationSummary.ready`, and emits `formReady`, `valueChange`, `statusChange`, `submitted`, and `invalidSubmit`
- `@aliifsoftware/eav-angular/styles.css`: Optional shared stylesheet defining `.eav-*` classes backed by `--eav-*` tokens (kept out of the JS bundle so `runtime.mjs` carries no duplicated component CSS)
- `eav-node`: Recursive schema node renderer that automatically renders nested `object` groups by depth `level`, `collection` tables, or leaf `<eav-field>` controls while respecting engine visibility rules
- `eav-field`: Resolves the field control from `EavFieldRegistryService` (with optional `[field]` input auto-resolved by `fieldName`) and wraps it in `<eav-field-shell>`
- `eav-field-shell`: Shared wrapper for level-aware labels, required indicators, hints, and validation error alerts
- `eav-collection`: Dynamic collection table with pagination and add/remove/clear actions (optional `[field]` input auto-resolved by `collectionPath`)
- `[eavVisibility]`: Declarative host-binding visibility directive driven by engine visibility rules

---

## `@aliifsoftware/eav-react`

### Hooks & Components

```tsx
import { EavCollection, EavField, EavForm, useEavEngine, useEavField } from '@aliifsoftware/eav-react';

// Declarative context usage:
<EavForm
  schema={authoringSchema}
  renderers={{ currency: CustomCurrencyInput }}
  onValidSubmit={(eav) => save(eav.exportState())}
  onInvalidSubmit={(eav, summary) => console.log(summary.errorsByPath)}
>
  <EavField path="customerName" />
  <EavCollection path="items">
    {({ rows, resolveFieldPath, append, removeByKey }) => (
      /* custom collection markup keyed by row.key */
    )}
  </EavCollection>
</EavForm>
```

`<EavForm>` separates engine lifecycle (`useEavEngineLifecycle`) from whole-store subscriptions so static JSX children never re-render on ordinary field edits, gates `onValidSubmit` on `summary.ready` (routing rule failures and active visible computation errors to `onInvalidSubmit`), and scopes generated `<EavField>` DOM IDs per form instance via React `useId()` unless overridden with an explicit `id` prop. Only render-prop children (`typeof children === 'function'`) subscribe to whole-store updates, and `snapshot` and `visibility` on `UseEavEngineResult` are lazy getters cached per store version so neither `getBlackboard().snapshot()` nor `evaluateVisibility()` executes unless read. Built-in `<EavField>`, `<EavCollection>`, `<EavNode>`, and `useEavHistory()` subscribe to the stable engine context so unrelated field edits cause zero extra renders in sibling fields. Pass an optional `textResolver?: EavTextResolver` prop to `<EavForm>` (or `<EavField>`) to localize labels, hints, validation messages, and option labels reactively. Import `@aliifsoftware/eav-react/styles.css` for the `--eav-*` design tokens; components fall back to standard CSS system colors (`ButtonBorder`, `Field`, `FieldText`, `GrayText`, `ButtonFace`, `currentColor`) with no inline color literals.

`<EavNode path="..." labels={{ add, remove }}/>` renders a schema subtree recursively, including objects, collections, and leaf fields. The `labels` prop is optional and defaults to English `Add` and `Remove`. `useEavEngine(schema?, options?)` and `<EavForm options={...}>` accept `UseEavEngineOptions` (`engineOptions`, `functions`, `validators`, `plugins` alongside compile and schema-transform options) registered before `compile()` freezes the function registry, and `UseEavEngineResult` exposes `engine` (`EavEngine`), `validation` (`EavValidation`), and `registerFunction()`. `useEavEngine()` cleans up store subscriptions through `useSyncExternalStore` and keeps metadata in `WeakMap`s with no `useEffect` disposal hook, so bare engines GC cleanly while remaining safe under `<StrictMode>` and React 19 `<Activity mode="hidden">`; callers attaching `AsyncValidationService` or stateful external-resource plugins should dispose them in their own lifecycle hook. `useEavField(engineOrValidationOrApi, path, validation?)` subscribes to a field-scoped cached slice (`getFieldSlice(path)`). `useEavCollection(engineOrApi, path)` exposes `{ rows, count, resolveFieldPath, append, removeAt, removeByKey }` backed by core transactional row keys. `useEavHistory(engine?)` wraps `EngineHistory` through `useSyncExternalStore`, with `canUndo`, `canRedo`, `depth`, `undo`, `redo`, `clear`, and `migrate`.

---

## Error Codes

Public core throws use `EavProtocolError` carrying a canonical `ErrorCode` from `@aliifsoftware/eav-core`. Evaluation errors are stored on the blackboard and reported in `ChangeSet.errors`.

| Code | Description |
|------|-------------|
| `COMPILE_INVALID_SYNTAX` | Expression syntax error during compilation |
| `COMPILE_CYCLE_DETECTED` | Circular dependency detected in rules |
| `COMPILE_UNDEFINED_IDENTIFIER` | Rule references an unknown field path |
| `COMPILE_INVALID_METADATA` | Invalid collection metadata, schema reference, field key, or `PATCH_METADATA` payload |
| `EVAL_UNDEFINED_RUNTIME_VALUE` | Referenced path has no value at evaluation time |
| `EVAL_TYPE_MISMATCH` | Operand or argument type mismatch during evaluation |
| `EVAL_DIVISION_BY_ZERO` | Division or modulo by zero |
| `EVAL_UNKNOWN_FUNCTION` | Function name not found in registry |
| `EVAL_INVALID_ARGUMENTS` | Invalid argument count passed to a function |
| `EVAL_INVALID_ARGUMENT` | Built-in received a domain-invalid value |
| `EVAL_NULL_OPERAND` | Numeric operator or ordered comparison received `null` |
| `EVAL_NUMERIC_OVERFLOW` | A node produced `NaN` or `Infinity` |
| `PARSE_MAX_DEPTH_EXCEEDED` | Expression nesting exceeds `MAX_EXPRESSION_DEPTH` |
| `MAX_DERIVATION_PASSES_EXCEEDED` | Plugin `deriveCommands` exceeded 10 passes |
| `REENTRANT_TRANSACTION` | `batch()`, `execute()`, `preview()`, `compile()`, `importState()`, `removeItemByKey()`, `undo()`, or `redo()` was called during `emit()`, or re-entrant `dispatch()` exceeded `maxReentrantQueueDepth` |
| `HISTORY_SCHEMA_VERSION_MISMATCH` | Undo or redo encountered a snapshot with a different schema version |
| `EAV_UNDO_INSIDE_BATCH` | `EngineHistory.undo()` was called while a `batch()` transaction was open |
| `EAV_REDO_INSIDE_BATCH` | `EngineHistory.redo()` was called while a `batch()` transaction was open |
| `EAV_RECOMPILE_INSIDE_BATCH` | `EavEngine.compile()` was called while a `batch()` transaction was open |
| `EAV_ENGINE_NOT_COMPILED` | Engine or history operation was called before `compile()` |
| `EAV_UNSUPPORTED_STATE_VERSION` | `importState()` received an unsupported snapshot version |
| `EAV_SCHEMA_VERSION_MISMATCH` | `importState()` received a snapshot whose defined `schemaVersion` differs from the compiled schema without `{ allowSchemaVersionMismatch: true }` |
| `EAV_TRANSACTION_ALREADY_ACTIVE` | `TransactionCoordinator.begin()`, `TransactionCoordinator.beginPreview()`, or `EavEngine.preview()` was called while a transaction was active |
| `EAV_NO_ACTIVE_TRANSACTION` | Transaction operation was called without an active transaction |
| `EAV_READONLY_BLACKBOARD` | Attempted direct `set()` or `delete()` on the read-only public blackboard view |
| `EAV_REGISTRY_FROZEN` | Attempted to register a function after `compile()` froze the registry |
| `EAV_DUPLICATE_FUNCTION` | Attempted to register a function name that already exists |
| `EAV_INVALID_VALIDATOR_NAME` | Attempted to register a custom validator with an empty name |
| `EAV_MIGRATION_ERROR` | State migration could not infer version, had duplicate steps, or failed to reach target version |
| `EAV_INVALID_SCHEMA_VERSION` | `SchemaTransform.transform()` received an authoring schema with a missing or blank `version` |
| `EAV_INVALID_TIME_ZONE` | `EavEngine` receives a blank or invalid IANA `timeZone` option |
| `EAV_INVALID_COMMAND` | Command has an unknown type, missing or blank path, invalid origin, or malformed payload |
| `EAV_READONLY_COMPUTED_FIELD` | Direct `SET_VALUE`, `DELETE`, or path-scoped `RESET` targeted a rule-bearing computed field |
| `EAV_COLLECTION_LIMIT_EXCEEDED` | Collection rows exceeded `maxCollectionRows` or `maxTotalCollectionRows`, or a concrete index exceeded `[0, maxCollectionIndex]` |
| `EAV_MAX_DERIVED_COMMANDS_EXCEEDED` | Cumulative plugin `deriveCommands()` emissions exceeded `maxDerivedCommands` in one transaction or `preview()` |
