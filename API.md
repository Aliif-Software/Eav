# API Reference

## `@eav/core`

### `EavEngine`

Computation engine for rule compilation, dependency tracking, and transactional state updates.

```typescript
class EavEngine implements IEavEngine, IExecutionEngine {
  constructor(blackboard?: IBlackboard, registry?: IFunctionRegistry)

  registerFunction(name: string, evaluate: FunctionCallback): void
  registerFunction(name: string, arity: FunctionArity, evaluate: FunctionCallback): void
  compile(schema: EavSchema | AuthoringSchema, options?: CompileOptions & SchemaTransformOptions): void
  dispatch(command: ActionCommand): ChangeSet
  batch(fn: (dispatch: (cmd: ActionCommand) => void) => void): ChangeSet
  execute(commands: ActionCommand[]): ChangeSet
  subscribe(listener: (cs: ChangeSet) => void): () => void
  registerPlugin(plugin: EavPlugin): void
  destroy(): void

  getBlackboard(): IBlackboard
  getSchema(): EavSchema
  getSchemaVersion(): string | undefined
  getFunctionRegistry(): IFunctionRegistryView
  isCompiled(): boolean
  evaluateVisibility(): Record<string, boolean>
  isFieldVisible(path: string): boolean
  appendItem(collectionPath: string, overrides?: Record<string, EngineValue>): ChangeSet
  removeItem(collectionPath: string, index: number): ChangeSet
  explain(path: string): FieldExplanation
  exportState(): ExportedEngineState
  importState(state: ExportedEngineState): ChangeSet
}
```

Custom functions must be registered before calling `compile()`.

### `EavEngineWithValidation`

Extends `EavEngine` with synchronous field validation, pluggable named validators, and the `value` expression alias.

```typescript
class EavEngineWithValidation extends EavEngine {
  registerValidator(name: string, validate: CustomValidatorFn): void
  hasValidator(name: string): boolean
  validateField(path: string): ValidationResult
  validateFieldValue(path: string, value: EngineValue): ValidationResult
  validateAll(): ValidationResult[]
  getValidationState(path: string): ValidationResult | undefined
  subscribeToValidations(listener: (results: ValidationResult[]) => void): () => void
}
```

Validation rule forms:

| Rule | Behavior |
|------|----------|
| `required` | Built-in validator requiring a non-empty value |
| `email` | Built-in validator checking email format when non-empty |
| Custom named validator | Registered via `registerValidator('iban', (value, ctx) => boolean)` |
| Expression | Any valid EAV expression where `value` aliases the field under validation (e.g. `value > 0`) |

### `SchemaTransform` & `AuthoringSchema`

Transforms a versioned authoring schema (`{ version, fields }`, including optional `ui` metadata and collection `schemaRef` definitions) into a flat `EavSchema`, `UiSchema`, and bidirectional `PathMap`.

```typescript
const { coreSchema, uiSchema, pathMaps } = new SchemaTransform({
  schemaRegistry: { LineItem: lineItemSchema },
}).transform(authoringSchema);
```

`EavEngine.compile()` also accepts an `AuthoringSchema` directly and records its `version` for `getSchemaVersion()` and `exportState()`.

### `AsyncValidationService`

Manages debounced asynchronous field validators with automatic `AbortController` cancellation on superseding edits.

### `lintSchema(schema)`

Performs static analysis on an `EavSchema` (checking for empty rules, syntax errors, and undefined dependencies) and returns `{ ok, issues }`.

### `EngineHistory` & Migrations

```typescript
import { EngineHistory, applyMigrations, ensureDefault, renamePath } from '@eav/core';

const history = new EngineHistory(engine);
history.attach();
history.undo();
history.redo();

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
  visibility?: { rule: string };
  collection?: { itemSchema: Record<string, EavField> };
}
```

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

### `ChangeSet`

```typescript
interface ChangeSet {
  transactionId: string;
  timestamp: number;
  changes: Record<string, EngineValue>;
  errors: Record<string, EvalError>;
  deletedPaths: string[];
}
```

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
}
```

### `EavPlugin`

```typescript
interface EavPlugin {
  name?: string;
  init(ctx: EngineContext): void;
  onCompile?(schema: EavSchema, ctx: EngineContext): void;
  beforeCommand?(command: ActionCommand, ctx: EngineContext): ActionCommand | void;
  afterTransaction?(changeSet: ChangeSet, ctx: EngineContext): void;
  onDestroy(): void;
}
```

---

## Built-in Functions

| Function | Arity | Description |
|----------|-------|-------------|
| `ABS` | 1 | Absolute value |
| `MIN` / `MAX` | Variadic (1+) | Minimum or maximum numeric value (supports collection wildcards) |
| `ROUND` | 1–2 | Round number to given decimal places (default `0`) |
| `SUM` / `COUNT` / `AVG` | Variadic (1+) | Sum, count, or average across arguments or collection wildcards |
| `IF` | 3 | Conditional branch `IF(condition, whenTrue, whenFalse)` |
| `SQRT` / `POWER` / `MOD` / `CEIL` / `FLOOR` | 1–2 | Standard math operations |
| `CONCAT` / `CONTAINS` | Variadic / 2 | String concatenation and substring/array membership check |

---

## `@eav/angular`

Built on Angular 22 Signal Forms (`@angular/forms/signals` — `form()`, `FieldTree`, `FormRoot`, `FormField`).

### Entrypoints

- `@eav/angular` — Schema transform types and `SchemaTransform` re-exports
- `@eav/angular/runtime` — Signal Form services (`EavFormService`, `EavEngineService`), components, directives, `provideEavForm()`, and `provideEavFieldRenderers()`

### Dependency Injection & Custom Field Renderers

Provide `provideEavForm()` on the host component that declares `<eav-form>`:

```typescript
@Component({
  providers: [
    ...provideEavForm(),
    ...provideEavFieldRenderers({ currency: CurrencyFieldComponent }),
  ],
  template: `<eav-form [schema]="schema">...</eav-form>`,
})
```

### Components & Directives

- `eav-form` — Form container; emits `formReady`, `valueChange`, `statusChange`, and `submitted`
- `eav-field` — Renders built-in field types (`text`, `number`, `email`, `date`, `textarea`, `select`, `checkbox`, `computed`) or delegates to custom components registered in `EavFieldRegistryService`
- `eav-collection` — Dynamic collection table with pagination and add/remove actions
- `[eavVisibility]` — Structural/attribute visibility binding driven by engine visibility rules

---

## `@eav/react`

### Hooks & Components

```tsx
import { EavCollection, EavField, EavForm, useEavEngine, useEavField } from '@eav/react';

// Declarative context usage:
<EavForm schema={authoringSchema} renderers={{ currency: CustomCurrencyInput }}>
  <EavField path="customerName" />
  <EavCollection path="items">
    {({ indices, itemPath, append, remove }) => (
      /* custom collection markup */
    )}
  </EavCollection>
</EavForm>
```

---

## Error Codes

| Code | Description |
|------|-------------|
| `COMPILE_INVALID_SYNTAX` | Expression syntax error during compilation |
| `COMPILE_CYCLE_DETECTED` | Circular dependency detected in rules |
| `COMPILE_UNDEFINED_IDENTIFIER` | Rule references an unknown field path |
| `EVAL_UNDEFINED_RUNTIME_VALUE` | Referenced path has no value at evaluation time |
| `EVAL_TYPE_MISMATCH` | Operand or argument type mismatch during evaluation |
| `EVAL_DIVISION_BY_ZERO` | Division or modulo by zero |
| `EVAL_UNKNOWN_FUNCTION` | Function name not found in registry |
| `EVAL_INVALID_ARGUMENTS` | Invalid argument count or value passed to function |
