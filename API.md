# API Reference

## Core Classes

### `EavEngine`

Main computation engine for rule evaluation and state management.

```typescript
class EavEngine implements IEavEngine, IExecutionEngine {
  constructor(blackboard?: IBlackboard, registry?: IFunctionRegistry)

  registerFunction(name: string, evaluate: FunctionCallback): void
  registerFunction(name: string, arity: FunctionArity, evaluate: FunctionCallback): void
  compile(schema: EavSchema): void
  dispatch(command: ActionCommand): ChangeSet
  batch(fn: (dispatch: (cmd: ActionCommand) => void) => void): ChangeSet
  execute(commands: ActionCommand[]): ChangeSet
  subscribe(listener: (cs: ChangeSet) => void): () => void
  registerPlugin(plugin: EavPlugin): void
  destroy(): void

  getBlackboard(): IBlackboard
  getFunctionRegistry(): IFunctionRegistry
  isCompiled(): boolean
}
```

#### Constructor

- `blackboard?: IBlackboard` - Optional custom blackboard implementation
- `registry?: IFunctionRegistry` - Optional custom function registry

#### Methods

**`registerFunction(name: string, evaluate: FunctionCallback): void`**

Registers a custom variadic function. Must be called before `compile()`.

```typescript
const engine = new EavEngine();

engine.registerFunction('DOUBLE_SUM', (args) => {
  return args.reduce<number>((sum, value) => sum + Number(value), 0) * 2;
});

engine.compile({
  a: { value: 10 },
  b: { value: 20 },
  result: { rule: 'DOUBLE_SUM(a, b)' }
});
```

**`registerFunction(name: string, arity: FunctionArity, evaluate: FunctionCallback): void`**

Registers a custom function with fixed arity or explicit variadic arity.

```typescript
engine.registerFunction('DOUBLE', 1, ([value]) => Number(value) * 2);
engine.registerFunction('ANY_COUNT', 'variadic', (args) => args.length);
```

The callback may return a raw `EngineValue` for success, or an
`EvalResult<EngineValue>` for structured errors.

**`compile(schema: EavSchema): void`**

Compiles a schema and initializes the engine. Must be called before dispatching commands.

```typescript
const engine = new EavEngine();
engine.compile({
  price: { value: 100 },
  quantity: { value: 2 },
  total: { rule: 'price * quantity' }
});
```

**`dispatch(command: ActionCommand): ChangeSet`**

Dispatches a single command to the engine.

```typescript
const changeSet = engine.dispatch({
  path: 'price',
  type: 'SET_VALUE',
  payload: 200,
  origin: 'USER'
});
```

**`batch(fn: (dispatch: (cmd: ActionCommand) => void) => void): ChangeSet`**

Executes multiple commands atomically. If any command fails, all changes are rolled back.

```typescript
engine.batch((dispatch) => {
  dispatch({ path: 'price', type: 'SET_VALUE', payload: 100, origin: 'USER' });
  dispatch({ path: 'quantity', type: 'SET_VALUE', payload: 5, origin: 'USER' });
});
```

**`subscribe(listener: (cs: ChangeSet) => void): () => void`**

Subscribes to state changes. Returns an unsubscribe function.

```typescript
const unsubscribe = engine.subscribe((changeSet) => {
  console.log('Changes:', changeSet.changes);
});

// Later...
unsubscribe();
```

**`registerPlugin(plugin: EavPlugin): void`**

Registers a plugin with the engine.

```typescript
engine.registerPlugin({
  name: 'my-plugin',
  init: (context) => { /* ... */ },
  onDestroy: () => { /* ... */ }
});
```

**`destroy(): void`**

Cleans up all resources, removes listeners, and destroys plugins.

```typescript
engine.destroy();
```

---

### `EavEngineWithValidation`

Extended engine with built-in validation support.

```typescript
class EavEngineWithValidation extends EavEngine {
  registerValidator(path: string, validator: Validator): void
  validate(path?: string): ValidationResult[]
  getValidationState(path: string): ValidationState
}
```

#### Methods

**`registerValidator(path: string, validator: Validator): void`**

Registers a synchronous validator for a field.

```typescript
engine.registerValidator('email', (value) => {
  if (!value.includes('@')) {
    return { valid: false, message: 'Invalid email' };
  }
  return { valid: true };
});
```

---

### `AsyncValidationService`

Service for managing asynchronous validations with debouncing and cancellation.

```typescript
class AsyncValidationService {
  constructor(
    engine: EavEngineWithValidation,
    options?: { debounceMs?: number }
  )

  registerAsyncValidator(path: string, validator: AsyncValidator): void
  validateAsync(path: string, value: EngineValue): Promise<ValidationResult>
  destroy(): void
}
```

#### Constructor

- `engine: EavEngineWithValidation` - The validation engine instance
- `options.debounceMs?: number` - Debounce delay in milliseconds (default: 300)

#### Methods

**`registerAsyncValidator(path: string, validator: AsyncValidator): void`**

Registers an async validator for a field.

```typescript
const asyncValidator = new AsyncValidationService(engine, {
  debounceMs: 200
});

asyncValidator.registerAsyncValidator('username', async (request) => {
  const response = await fetch(`/api/check-username?value=${request.value.value}`);
  const available = await response.json();

  return {
    path: request.path,
    valid: available,
    message: available ? 'Username available' : 'Username taken'
  };
});
```

**`validateAsync(path: string, value: EngineValue): Promise<ValidationResult>`**

Triggers async validation for a field. Automatically cancels previous pending validations.

---

### `InMemoryBlackboard`

Default blackboard implementation with immutable snapshots.

```typescript
class InMemoryBlackboard implements IBlackboard {
  get(path: string): ValueNode | undefined
  set(path: string, node: ValueNode): void
  delete(path: string): void
  snapshot(): Readonly<Record<string, ValueNode>>
}
```

---

### `FunctionRegistry`

Registry for built-in and custom functions.

```typescript
class FunctionRegistry implements IFunctionRegistry {
  static createWithBuiltins(): FunctionRegistry

  get(name: string): FunctionDefinition | undefined
  register(def: FunctionDefinition): void
  registerFunction(name: string, evaluate: FunctionCallback): void
  registerFunction(name: string, arity: FunctionArity, evaluate: FunctionCallback): void
  freeze(): void
  isFrozen(): boolean
}
```

Use `registerFunction()` for simple custom functions. Use `register()` when you
need to provide a complete `FunctionDefinition` manually.

#### Built-in Functions

| Function | Description | Example |
|----------|-------------|---------|
| `ABS(x)` | Absolute value | `ABS(-5)` → `5` |
| `MIN(a, b, ...)` | Minimum value | `MIN(1, 2, 3)` → `1` |
| `MAX(a, b, ...)` | Maximum value | `MAX(1, 2, 3)` → `3` |
| `ROUND(x, digits)` | Round to decimal places | `ROUND(3.14159, 2)` → `3.14` |
| `SUM(a, b, ...)` | Sum of values | `SUM(1, 2, 3)` → `6` |

---

### `Parser`

Recursive descent parser for expression rules.

```typescript
class Parser {
  parse(input: string): ParseResult<ASTNode>
}
```

---

### `Evaluator`

AST evaluator with context support.

```typescript
class Evaluator {
  constructor(registry: IFunctionRegistry)

  evaluate(
    node: ASTNode,
    context: Record<string, ValueNode>
  ): EvalResult<EngineValue>
}
```

---

### `DependencyGraph`

Directed Acyclic Graph for dependency tracking.

```typescript
class DependencyGraph implements IDependencyGraph {
  register(target: string, dependencies: string[]): void
  unregister(target: string): void
  getExecutionPlan(changedPaths: string[]): string[]
  detectCycles(): string[][]
  hasPath(path: string): boolean
  getDependencies(path: string): string[]
}
```

---

## Types

### `EavSchema`

```typescript
type EavSchema = Record<string, EavField>;
```

Schema definition mapping paths to field definitions.

### `EavField`

```typescript
interface EavField {
  value?: EngineValue;
  rule?: string;
  metadata?: Record<string, unknown>;
}
```

- `value` - Static initial value
- `rule` - Expression rule for computed values
- `metadata` - Arbitrary metadata for plugins/UI

### `ActionCommand`

```typescript
type ActionCommand =
  | SetValueCommand
  | DeleteCommand
  | ResetCommand
  | PatchMetadataCommand;
```

Union type for all supported commands.

#### `SetValueCommand`

```typescript
interface SetValueCommand {
  path: string;
  type: 'SET_VALUE';
  payload: EngineValue;
  origin: string;
}
```

#### `DeleteCommand`

```typescript
interface DeleteCommand {
  path: string;
  type: 'DELETE';
  origin: string;
}
```

#### `ResetCommand`

```typescript
interface ResetCommand {
  path: string;
  type: 'RESET';
  resetTo: 'TO_SCHEMA_DEFAULT' | 'DELETE';
  origin: string;
}
```

#### `PatchMetadataCommand`

```typescript
interface PatchMetadataCommand {
  path: string;
  type: 'PATCH_METADATA';
  metadata: Partial<EavField>;
  origin: string;
}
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

Result of a transaction containing all changes, errors, and deleted paths.

### `ValueNode`

```typescript
type ValueNode =
  | { kind: 'value'; value: EngineValue }
  | { kind: 'error'; error: EvalError };
```

Discriminated union for value or error states.

### `FunctionArity`

```typescript
type FunctionArity = number | 'variadic';
```

### `FunctionCallback`

```typescript
type FunctionCallback = (args: EngineValue[]) => EngineValue | EvalResult<EngineValue>;
```

### `EavPlugin`

```typescript
interface EavPlugin {
  name: string;
  init: (context: EngineContext) => void;
  onDestroy: () => void;
}
```

Plugin interface for extending engine functionality.

### `EngineContext`

```typescript
interface EngineContext {
  id: string;
  getState(path: string): ValueNode | undefined;
  getSnapshot(): Readonly<Record<string, ValueNode>>;
  metadata: Record<string, unknown>;
  dispatch(command: ActionCommand): void;
}
```

Context provided to plugins for interacting with the engine.

---

## Error Codes

| Code | Description |
|------|-------------|
| `COMPILE_INVALID_SYNTAX` | Rule syntax error during compilation |
| `COMPILE_CYCLE_DETECTED` | Circular dependency detected |
| `EVAL_UNDEFINED_RUNTIME_VALUE` | Referenced path has no value |
| `EVAL_TYPE_MISMATCH` | Type error during evaluation |
| `EVAL_DIVISION_BY_ZERO` | Division by zero |
| `EVAL_UNKNOWN_FUNCTION` | Function not found in registry |
| `EVAL_INVALID_ARGUMENT_COUNT` | Wrong number of function arguments |
| `TRANSACTION_INVALID_COMMAND` | Invalid command structure |

---

## Usage Examples

### Basic Form with Calculations

```typescript
import { EavEngine } from 'eav';

const engine = new EavEngine();

engine.compile({
  price: { value: 100 },
  quantity: { value: 2 },
  discount: { value: 0.1 },
  subtotal: { rule: 'price * quantity' },
  discountAmount: { rule: 'subtotal * discount' },
  total: { rule: 'subtotal - discountAmount' }
});

// Subscribe to changes
const unsubscribe = engine.subscribe((changeSet) => {
  console.log('Changed:', Object.keys(changeSet.changes));
});

// Update value - triggers cascading recalculation
engine.dispatch({
  path: 'quantity',
  type: 'SET_VALUE',
  payload: 5,
  origin: 'USER'
});

// Cleanup
unsubscribe();
engine.destroy();
```

### Async Validation

```typescript
import { EavEngineWithValidation, AsyncValidationService } from 'eav';

const engine = new EavEngineWithValidation();

engine.compile({
  username: { value: '' },
  email: { value: '' }
});

const asyncValidator = new AsyncValidationService(engine, {
  debounceMs: 300
});

// Register async validator
asyncValidator.registerAsyncValidator('username', async (request) => {
  const isAvailable = await checkUsername(request.value.value);
  return {
    path: request.path,
    valid: isAvailable,
    message: isAvailable ? 'Available' : 'Taken'
  };
});

// Validation is triggered automatically on value changes
engine.dispatch({
  path: 'username',
  type: 'SET_VALUE',
  payload: 'johndoe',
  origin: 'USER'
});
```

### Plugin Development

```typescript
const loggingPlugin = {
  name: 'logger',
  init: (context) => {
    console.log('Plugin initialized:', context.id);
  },
  onDestroy: () => {
    console.log('Plugin destroyed');
  }
};

engine.registerPlugin(loggingPlugin);
```

---

## Best Practices

1. **Always call `destroy()`** when done to prevent memory leaks
2. **Use `batch()`** for multiple related changes to ensure atomicity
3. **Unsubscribe** from change notifications when components unmount
4. **Handle errors** in ChangeSet.errors for production robustness
5. **Freeze function registry** before compiling for thread safety
