# API Reference

## Core Classes

### `EavEngine`

Main computation engine for rule evaluation and state management.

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

Custom functions must be registered **before** `compile()` (registry freezes at compile).

### `EavEngineWithValidation`

Extends `EavEngine` with schema validation rules, pluggable named validators (`registerValidator`), and the `value` alias in expressions.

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
| `required` | Non-empty value (built-in registered validator) |
| `email` | Practical email shape when non-empty (built-in registered validator) |
| Custom named validator | Registered via `registerValidator('iban', (value, ctx) => ...)` |
| Expression | EAV expression; `value` aliases the field under validation (e.g. `value > 0`) |

### `AsyncValidationService`

Debounced async validators with AbortController cancellation.

### `lintSchema(schema)`

Static schema analysis (empty rules, bad syntax, undefined deps). Returns `{ ok, issues }`.

---

## Types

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
  | ResetCommand         // RESET (scope/mode payload)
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

### `FieldExplanation` / `ExportedEngineState`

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

`importState` rehydrates **editable** (non-rule) paths and triggers recompute.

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

| Function | Arity | Notes |
|----------|-------|--------|
| `ABS` | 1 | |
| `MIN` / `MAX` | variadic | At least one number |
| `ROUND` | 1–2 | |
| `SUM` / `COUNT` / `AVG` | variadic | Collection wildcards supported |
| `IF` | 3 | |
| `SQRT` / `POWER` / `MOD` / `CEIL` / `FLOOR` | fixed | |
| `CONCAT` / `CONTAINS` | string helpers | |

---

## Angular (`@eav/angular`)

### Entrypoints

- `@eav/angular` — schema transform only (framework-light)
- `@eav/angular/runtime` — services, components, directives, demo

### Schema transform

```typescript
const result = new SchemaTransform({
  schemaRegistry: { LineItem: lineItemSchema }, // optional named collection refs
}).transform(ngSchema);

// result.coreSchema includes visibility, validations, collections
```

`NgEavSchema.version` is required.

### DI

Projected `eav-field` content resolves injectors from the **declaring parent**. Provide once on that host:

```typescript
@Component({
  providers: provideEavForm(), // EavEngineService + EavFormService
  template: `<eav-form [schema]="schema">...</eav-form>`,
})
```

`EavEngineService` is **not** `providedIn: 'root'` (multi-form safe).

### Components

- `eav-form` — form host; outputs `formReady`, `valueChange`, `statusChange`, `submitted`
- `eav-field` — text/number/email/date/textarea/select/checkbox/computed + a11y
- `eav-collection` — dynamic rows
- `eavVisibility` — show/hide from engine visibility rules

Validation on form controls is **engine-backed** (same rules as core).

---

## History & migrations (`@eav/core`)

```typescript
import { EngineHistory, applyMigrations, renamePath } from '@eav/core';

const history = new EngineHistory(engine);
history.attach();
// … user edits …
history.undo();
history.redo();

const migrated = applyMigrations(state, schema, '1.0', '2.0', [
  { from: '1.0', to: '2.0', migrate: (s) => renamePath(s, 'oldPrice', 'price') },
]);
engine.importState(migrated.state);
```

## React (`@eav/react`)

```typescript
const eav = useEavEngine(schema);
const price = useEavField(eav, 'price');
// UI kit:
// <EavForm schema={…}>{(eav) => <EavField engine={eav} path="price" />}</EavForm>
```

---

## Error Codes

| Code | Description |
|------|-------------|
| `COMPILE_INVALID_SYNTAX` | Rule syntax error during compilation |
| `COMPILE_CYCLE_DETECTED` | Circular dependency detected |
| `COMPILE_UNDEFINED_IDENTIFIER` | Rule references unknown path |
| `EVAL_UNDEFINED_RUNTIME_VALUE` | Referenced path has no value |
| `EVAL_TYPE_MISMATCH` | Type error during evaluation |
| `EVAL_DIVISION_BY_ZERO` | Division by zero |
| `EVAL_UNKNOWN_FUNCTION` | Function not found in registry |
| `EVAL_INVALID_ARGUMENTS` | Wrong number/type of function arguments |
