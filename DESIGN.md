# EAV Engine design contract

This file records the permanent design rules, settled contracts, and verified invariants for this
repository. If a change conflicts with this file, update this file in the same change and explain
why.

## Writing style

Use plain prose. Do not use em dashes, en dashes, arrows, emojis, decorative symbols, section signs,
or heavy emphasis. Prefer short sentences and ordinary words. Avoid generated sounding filler such
as "binding specification", "governing principles", and "in particular". Keep code and file paths
in backticks.

## 1. Code style

Use named constants for every fixed value. Keep shared error codes in `ErrorCode`, shared limits in
`constants.ts`, and shared behavior names in a union type or const object. Do not repeat literal
strings or numbers in implementation code and tests when a name already exists. Command fields use
`CommandType` and `CommandOrigin`, built in names use `FunctionName`, errors use `ErrorCode`, hidden
policies use `HiddenValueBehavior`, and numeric modes use `NumericMode`. This applies to tests in the
same way as source. Scan the full diff for quoted literals that match a named constant before
calling a change complete. Use globally defined design tokens instead of raw color or size literals
in components.

Keep functions small and focused on one job. Prefer clear names, early returns, and shallow
nesting. Keep modules cohesive and dependencies explicit. Use pure functions where practical and
keep mutable state inside one owner.

Let the types express intent. Prefer unions and exhaustive switches over boolean flag arguments.
Do not use `any` outside parser and adapter boundaries. Do not use non-null assertions to silence
the compiler. Handle `undefined` and `null` explicitly.

Prefer composition over inheritance. Do not build a base class to share a few lines. Do not add
interfaces, factories, registries, or layers until a second real caller needs them. Keep helpers
local until they are used in more than one place. Direct code beats speculative structure.

Comments explain why a choice exists. They do not restate the code. Tests describe behavior with
plain names and cover one case each.

When a named constant or small helper would make a rule clearer, add it in the same change.

## 2. Design rules

1. No implicit defaults. Any behavior that can surprise a caller needs an explicit typed contract:
   `onHide`, `historyPolicy`, `arity`, `HiddenValueBehavior`, submit callbacks, empty aggregate
   results, and pending async submit behavior.
2. Strict modular TypeScript. Prefer discriminated unions over optional flags. Do not use
   `args[0]!` in evaluator code. Do not keep dead fallback branches.
3. Invalid input is an error. Unknown identifiers, non-finite numbers, out-of-range arguments,
   re-entrant dispatch, schema version mismatches, and arity errors fail instead of being coerced.
4. Breaking changes are allowed at this stage. Do not add deprecated aliases or legacy overloads
   to keep old APIs working. Update all call sites in the same change.
5. Core owns the rules. Adapters read Core state. Do not reimplement visibility, validation, or
   coercion in adapter code.

## 3. Verified invariants

These behaviors are verified in the source. Do not rewrite or break them. If evidence contradicts
an entry here, update this table first.

| Area | Invariant | Source |
| --- | --- | --- |
| Function registry | `FunctionRegistry.createWithBuiltins()` is constructed per engine instance, so there is no module global leakage. | `packages/core/src/core/engine.ts` (`FunctionRegistry.createWithBuiltins`) |
| Async validation | 300 ms debounce plus `requestId`, `AbortController`, and `isCurrentRequest()` after each `await`. A stale response test exists. | `packages/core/src/validation/async-validation.ts` (`isCurrentRequest`), `packages/core/tests/validation.spec.ts` |
| State import | `importEngineState()` skips rule bearing fields and recomputes dependents. Stale v1 computed values do not survive. | `packages/core/src/core/engine-state-io.ts` (`importEngineState`) |
| Row local fan out | Editing `items[k].qty` recomputes only `[items[k].lineTotal, grandTotal]`. | `packages/core/src/core/engine.ts` |
| Transaction rollback | `restoreStateBackup()` restores schema, compiled fields, DAG, blackboard, pending transaction buffers, collection row keys, and validation rules. Nested `batch()` frames use per-frame savepoints; only the outermost frame commits and emits one `ChangeSet`. | `packages/core/src/core/engine.ts` (`restoreStateBackup`, `runTransaction`), `packages/core/src/core/transaction.ts` |
| Core `required` | Accepts `0` and `false`. Rejects `null`, `undefined`, and `''`. | `packages/core/src/validation/engine-with-validation.ts` |
| Numeric `+` | Requires two numbers. `"" + 10` raises `EVAL_TYPE_MISMATCH`, never string concatenation. | `packages/core/src/parser/evaluator.ts` |
| React number draft | `EavInputField` keeps a `rawDraft` buffer so `"1."` is not overwritten. | `packages/react/src/ui/eav-input-field.tsx` (`rawDraft`) |
| Wildcard evaluation | `evaluateWildcardPath()` matches actual context keys. There are no `0..length-1` holes. | `packages/core/src/parser/evaluator.ts` (`evaluateWildcardPath`) |
| UI row keying | Core owns transactional collection row keys (`rowKey` to concrete engine index), preserved across rollback, undo, redo, and `importState()`. Both Angular and React read core row identity. | `packages/core/src/core/engine.ts` (`getCollectionRows`, `resolveCollectionPath`), `packages/angular/src/components/eav-collection.component.ts`, `packages/react/src/use-eav-collection.ts` |
| React version bump | `bumpEngineVersion()` uses a WeakMap. | `packages/react/src/engine-version.ts` (`bumpEngineVersion`) |

## 4. Settled contracts

### 4.1 Null arithmetic: strict, no `null` to `0` coercion

- Numeric operators (`+ - * /`, unary `-`) and ordered comparisons (`< <= > >=`) return
  `EVAL_NULL_OPERAND` when either operand is `null`. Other non numbers return `EVAL_TYPE_MISMATCH`.
- Equality (`==`, `!=`) works with `null`.
- Empty number inputs commit `null`, not `''`.
- `COALESCE(...)` and `IF(...)` are lazy. `IS_NULL(x)` may be eager.
- `SUM` and `AVG` skip `null` operands. When no non-null operands remain, `SUM` returns `0` and
  `AVG` returns `null`. Authors write `COALESCE` inside item formulas when they need zero.
- `MIN` and `MAX` skip `null` operands. When no non-null operands remain, both return `null`.

### 4.2 Functions: discriminated union, one arity gate

```ts
type FunctionArity =
  | { readonly kind: 'exact'; readonly count: number }
  | { readonly kind: 'range'; readonly min: number; readonly max: number }
  | { readonly kind: 'variadic'; readonly min: number };

type FunctionDefinition =
  | { readonly mode: 'eager'; name: string; arity: FunctionArity;
      evaluate(args: readonly EngineValue[]): EvalResult<EngineValue> }
  | { readonly mode: 'lazy'; name: string; arity: FunctionArity;
      evaluate(args: readonly ASTNode[], ctx: LazyEvalContext): EvalResult<EngineValue> };
```

- There are no `arity: number | 'variadic'` overloads.
- `ROUND` uses `{ kind: 'exact', count: 2 }` and requires an integer `digits` argument with
  `|digits| <= 15`. Out-of-range or non-integer `digits` fail with `EVAL_INVALID_ARGUMENT`.
- `TODAY()` builds the date from local year, month, and day parts. It does not use UTC.
- `MIN` and `MAX` accept nested arrays from wildcard paths and skip `null` operands. `CONTAINS`
  accepts `(string, string)` for substring checks and `(array, value)` for membership.
- The evaluator checks arity once before dispatch, then branches on `mode`.
- `ROUND` rounds halves away from zero through string and `BigInt` math in both adapters. The
  evaluator accumulates `SUM`, `AVG`, and `SUM_IF` through the active `NumericAdapter` so fixed
  decimal totals do not drift above one billion.
- `evaluateChecked()` wraps every node boundary. Any `NaN` or `Infinity` fails with
  `EVAL_NUMERIC_OVERFLOW`, including inside custom functions.

### 4.3 Parser and lookups

- `MAX_EXPRESSION_DEPTH = 100` in `ParserOptions`. One `withDepth()` wraps `parseExpression`,
  `parseConditional`, and `parseUnary`. Exceeding the limit fails with `PARSE_MAX_DEPTH_EXCEEDED`.
- `Object.hasOwn()` guards both `evaluateIdentifier` and `evaluateMemberExpression`.
- Schema lint rejects visibility and value feedback cycles in addition to `field.rule` cycles.

### 4.4 Plugins: read only observers and explicit derivations

```ts
interface ReadonlyEngineView {
  readonly isCompiled: boolean;
  getValue(path: string): ValueNode | undefined;       // cloned nodes only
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

- `deriveCommands` is the only mutation channel for a plugin. Plugins run in registration order
  within the same transaction and stop with `MAX_DERIVATION_PASSES_EXCEEDED` after 10 passes.
- `afterTransaction` runs only after a committed transaction with a non-empty `ChangeSet`. It is
  skipped on rollback or no-op transactions.
- `batch()`, `execute()`, `compile()`, `importState()`, `undo()`, and `redo()` throw
  `REENTRANT_TRANSACTION` when called during `emit()`. Re-entrant `dispatch()` calls during `emit()`
  queue FIFO up to `maxReentrantQueueDepth` and throw `REENTRANT_TRANSACTION` if the bound is
  exceeded.

### 4.5 Hidden fields: required `onHide`

```ts
type HiddenValueBehavior = 'omit' | 'preserve' | 'reset';
interface FieldVisibilityRule {
  readonly rule: string;
  readonly onHide: HiddenValueBehavior; // required, no default
}
```

- Validation skips paths where `!isFieldVisible(path)`.
- `recomputeField()` reads effective values. Hidden with `omit` reads as `null`. Hidden with
  `preserve` reads the raw value. Hidden with `reset` commits `null` when a field transitions from
  visible to hidden, and on `compile()` or `importEngineState()` if the field starts hidden with a
  non-null value.
- Visibility is evaluated from raw blackboard values. `buildEvaluationContext(path,
  useEffectiveValues)` passes `false` from `isFieldVisible` and `true` from `recomputeField`.
- `resolveVisibilityEvaluator()` selects `decimalEvaluator` when the visibility field or any
  dependency of its rule has `precision: DECIMAL`. This keeps Nisab style boundaries exact.
- Reset policies check current visibility and recompute dependents until no further reset is needed.

### 4.6 Validation and submit

- `required` means not null, not undefined, and not empty string. It accepts `0` and `false` in
  Core, Angular, React, and the linter. `requiredTrue` checks `value === true` for consent boxes
  and must be registered in all four places, including the named validator skip list in
  `schema-linter.ts`.
- `<EavForm>` exposes `onValidSubmit(api)` and optional `onInvalidSubmit(api, summary)`.
- `validateAll()` stays synchronous and returns `ValidationResult[]`.
  `getValidationSummary()` awaits in-flight async validators and returns `Promise<ValidationSummary>`.
  `<EavForm>` awaits that result before calling `onValidSubmit` or `onInvalidSubmit`.
- `ValidationSummary` contains `valid`, `results: ValidationResult[]`, and
  `errorsByPath: Record<string, string[]>`.
- `getValidationResults()` merges synchronous and resolved async results. React `validations` reads
  that list, so async failures reach field components without a separate summary call.

### 4.7 DAG cleanup

- `dynamicEdges` is `Map<target, Map<wildcardPath, Set<concretePath>>>`.
- `replaceWildcardEdges()` replaces a bucket. `clearDynamicEdgesForPrefix(prefix)` removes stale
  buckets. One `syncCollectionWildcards(collectionPath)` helper serves append, remove, and
  `importEngineState()`.

### 4.8 React 19 adapter

- One cached immutable snapshot per committed transaction through `useSyncExternalStore`.
- Render children directly inside `EavFormContext.Provider`. Do not mutate React context refs during render.
- `<EavNode>` takes optional `labels` for the collection `add` and `remove` buttons. Keep the English defaults for callers that do not localize.
- One headless `useEavField` return shape. All field components wire `onInteract` and `onBlur`.
- Use only `--eav-*` tokens in component code. Do not put color literals in components. Define the
  values once in the exported `@aliifsoftware/eav-react/styles.css`. `apps/shared/theme.css` aliases
  `--eav-*` explicitly.

### 4.9 History and migrations

- `applyMigrations()` stays pure. `EngineHistory.migrate(policy)` takes one `MigrationPolicy`:
  `{ kind: MigrationPolicyKind.Clear }` or `{ kind: MigrationPolicyKind.Transform, transform }`.
  Adapters reuse the exported `MigrationPolicy` type instead of restating the union.
- `undo()` and `redo()` reject calls inside an active batch (`EAV_UNDO_INSIDE_BATCH`,
  `EAV_REDO_INSIDE_BATCH`) or during `emit()` (`REENTRANT_TRANSACTION`). They update stacks before
  `importState()` and restore prior stacks if `importState()` throws.
- `subscribeToCompiles()` clears history atomically when a new schema compiles.
- `undo()` and `redo()` throw `HISTORY_SCHEMA_VERSION_MISMATCH` when a snapshot version differs
  from `engine.getSchemaVersion()`.

### 4.10 Collections and precision

- `SchemaTransform.transformFields()` recurses into `field.fields`, including inside collection
  item schemas, and flattens nested objects to dotted paths.
- Wildcard paths normalize every index segment in `syncCollectionWildcards()`.
  `buildEvaluationContextForPath()` binds `$parent` and `$index`; `canonicalizeItemDependencies()`
  resolves those scoped names to concrete paths.
- `NumericAdapter` uses a real fixed point backend with six decimal places and `BigInt`
  intermediate values. `MAX_DECIMAL_MAGNITUDE` is `1e15` and rejects larger inputs in O(1). Values
  returned to callers are JS `number`, so they keep about 15 significant digits in total. Results
  are exact to six decimals up to `9e9`, exact to two decimals up to `9e13`, and exact for integers
  up to `Number.MAX_SAFE_INTEGER`. Authors who need exact results beyond that boundary keep values
  as strings or scaled integers in their own storage.
- Dependencies in collection item rules resolve to root paths only when no sibling or nested item
  field with the same name exists. Append inserts every sibling into the schema before compiling
  any of them so the check sees the full item.
- Built ins include `SUM_IF`, `COUNT_IF`, `ANY`, `ALL`, and string and date helpers.

### 4.11 Error codes

Keep all error codes in `ErrorCode` inside `constants.ts` and document them in `API.md`.

| ErrorCode | Condition |
| --- | --- |
| `EVAL_NULL_OPERAND` | Numeric operator or ordered comparison receives `null`. |
| `EVAL_INVALID_ARGUMENT` | Built-in receives a domain-invalid value, such as `ROUND` with non-integer digits or `|digits| > 15`. |
| `EVAL_NUMERIC_OVERFLOW` | Any evaluated node produces `NaN` or `Infinity`. |
| `PARSE_MAX_DEPTH_EXCEEDED` | Expression nesting exceeds `MAX_EXPRESSION_DEPTH`. |
| `MAX_DERIVATION_PASSES_EXCEEDED` | Plugin `deriveCommands` loop exceeds 10 passes. |
| `REENTRANT_TRANSACTION` | `batch()`, `execute()`, `compile()`, `importState()`, `undo()`, or `redo()` is called during `emit()`, or re-entrant `dispatch()` exceeds `maxReentrantQueueDepth`. |
| `HISTORY_SCHEMA_VERSION_MISMATCH` | `undo()` or `redo()` encounters a snapshot whose version differs from `engine.getSchemaVersion()`. |
| `EAV_UNDO_INSIDE_BATCH` | `EngineHistory.undo()` is called while a `batch()` transaction is open. |
| `EAV_REDO_INSIDE_BATCH` | `EngineHistory.redo()` is called while a `batch()` transaction is open. |
| `EAV_RECOMPILE_INSIDE_BATCH` | `EavEngine.compile()` is called while a `batch()` transaction is open. |
| `EAV_ENGINE_NOT_COMPILED` | Public engine or history operation is called before `compile()`. |
| `EAV_UNSUPPORTED_STATE_VERSION` | `importState()` receives an unsupported snapshot version. |
| `EAV_TRANSACTION_ALREADY_ACTIVE` | `TransactionCoordinator.begin()` is called while a transaction is active. |
| `EAV_NO_ACTIVE_TRANSACTION` | Transaction operation is called without an active transaction. |
| `EAV_READONLY_BLACKBOARD` | Direct `set()` or `delete()` is attempted on the read-only public blackboard view. |
| `EAV_REGISTRY_FROZEN` | A function is registered after `compile()` froze the function registry. |
| `EAV_DUPLICATE_FUNCTION` | A function name is registered twice. |
| `EAV_INVALID_VALIDATOR_NAME` | A custom validator is registered with an empty name. |
| `EAV_MIGRATION_ERROR` | State migration fails due to missing source version, duplicate step, or incomplete path. |
| `EAV_INVALID_SCHEMA_VERSION` | `SchemaTransform.transform()` receives an authoring schema with a missing or blank `version`. |

## 5. Working agreements

- Tests: `pnpm -r run test` from the repo root. `pnpm run check` runs typecheck, lint, format,
  tests, benchmarks, build, and `verify:pack`.
- Test style: Vitest with `environment: 'node'` in Core, Angular, and React. React DOM tests use a
  per file `// @vitest-environment jsdom` directive and the jsdom and react-dom dev dependencies.
- Packaging: `scripts/verify-pack.mjs` checks package exports, the React stylesheet export, the
  absence of raw `--color-*` references in React sources, and CJS and ESM smoke imports. It also
  packs `@aliifsoftware/eav-core`, installs the tarball in an isolated temporary directory, and runs
  a consumer smoke check there. React and Angular keep in-repo smoke checks because of their peer
  dependencies.
- Docs: when a contract changes, update `API.md`, `docs`, and `CHANGELOG.md` in the same change.
