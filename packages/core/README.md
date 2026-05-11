# @eav/core

Framework-agnostic EAV computation engine.

This package contains the core runtime and contracts only:

- model and command contracts
- parser/evaluator
- dependency graph and recomputation
- transaction coordination and rollback
- validation runtime

## Custom functions

The parser accepts any identifier-style function call, and the evaluator resolves
the function name through the engine function registry. Register custom functions
before `compile()`.

```typescript
import { EavEngine } from '@eav/core';

const engine = new EavEngine();

engine.registerFunction('CUSTOMFUNC', (args) => {
  return args.reduce<number>((sum, value) => sum + Number(value), 0) * 2;
});

engine.compile({
  a: { value: 10 },
  b: { value: 20 },
  result: { rule: 'CUSTOMFUNC(a, b)' },
});
```

`registerFunction(name, fn)` defaults to variadic arity. Use
`registerFunction(name, arity, fn)` for fixed-arity functions:

```typescript
engine.registerFunction('DOUBLE', 1, ([value]) => Number(value) * 2);
```

Return a raw `EngineValue` for success, or return `EvalResult<EngineValue>` when
the function needs to report a structured evaluation error.

