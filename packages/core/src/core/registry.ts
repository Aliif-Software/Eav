import { FunctionDefinition, EvalResult, EngineValue } from './model';

export interface IFunctionRegistry {
  get(name: string): FunctionDefinition | undefined;
  register(def: FunctionDefinition): void;
  freeze(): void;
  isFrozen(): boolean;
}

export class FunctionRegistry implements IFunctionRegistry {
  private readonly definitions = new Map<string, FunctionDefinition>();
  private frozen = false;

  get(name: string): FunctionDefinition | undefined {
    return this.definitions.get(name);
  }

  register(def: FunctionDefinition): void {
    if (this.frozen) {
      throw new Error(
        `Cannot register function "${def.name}": registry is frozen. ` +
          'Registration must occur before compile().',
      );
    }

    if (this.definitions.has(def.name)) {
      throw new Error(`Function "${def.name}" is already registered`);
    }

    this.definitions.set(def.name, def);
  }

  freeze(): void {
    this.frozen = true;
  }

  isFrozen(): boolean {
    return this.frozen;
  }

  // Built-in functions for v0.1
  static createWithBuiltins(): FunctionRegistry {
    const registry = new FunctionRegistry();

    // ABS(x)
    registry.register({
      name: 'ABS',
      arity: 1,
      evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
        const x = args[0];
        if (typeof x !== 'number') {
          return {
            ok: false,
            error: {
              code: 'EVAL_TYPE_MISMATCH',
              message: `ABS expected number, got ${typeof x}`,
            },
          };
        }
        return { ok: true, value: Math.abs(x) };
      },
    });

    // MIN(a, b)
    registry.register({
      name: 'MIN',
      arity: 2,
      evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
        const [a, b] = args;
        if (typeof a !== 'number' || typeof b !== 'number') {
          return {
            ok: false,
            error: {
              code: 'EVAL_TYPE_MISMATCH',
              message: 'MIN expects two numbers',
            },
          };
        }
        return { ok: true, value: Math.min(a, b) };
      },
    });

    // MAX(a, b)
    registry.register({
      name: 'MAX',
      arity: 2,
      evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
        const [a, b] = args;
        if (typeof a !== 'number' || typeof b !== 'number') {
          return {
            ok: false,
            error: {
              code: 'EVAL_TYPE_MISMATCH',
              message: 'MAX expects two numbers',
            },
          };
        }
        return { ok: true, value: Math.max(a, b) };
      },
    });

    // ROUND(x, digits?)
    registry.register({
      name: 'ROUND',
      arity: 'variadic',
      evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
        if (args.length === 0 || args.length > 2) {
          return {
            ok: false,
            error: {
              code: 'EVAL_INVALID_ARGUMENTS',
              message: `ROUND expects 1-2 arguments, got ${args.length}`,
            },
          };
        }
        const x = args[0];
        const digits = args.length === 2 ? args[1] : 0;
        if (typeof x !== 'number' || typeof digits !== 'number') {
          return {
            ok: false,
            error: {
              code: 'EVAL_TYPE_MISMATCH',
              message: `ROUND expected numbers, got ${typeof x}, ${typeof digits}`,
            },
          };
        }
        const factor = Math.pow(10, digits);
        return { ok: true, value: Math.round(x * factor) / factor };
      },
    });

    // SUM(a, b, ...)
    registry.register({
      name: 'SUM',
      arity: 'variadic',
      evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
        if (args.length === 0) {
          return {
            ok: false,
            error: {
              code: 'EVAL_INVALID_ARGUMENTS',
              message: 'SUM expects at least 1 argument',
            },
          };
        }
        let total = 0;
        for (const arg of args) {
          if (typeof arg !== 'number') {
            return {
              ok: false,
              error: {
                code: 'EVAL_TYPE_MISMATCH',
                message: `SUM expected numbers, got ${typeof arg}`,
              },
            };
          }
          total += arg;
        }
        return { ok: true, value: total };
      },
    });

    return registry;
  }
}
