import { ErrorCode } from '../constants';
import {
  FunctionDefinition,
  EvalResult,
  EngineValue,
  FunctionArity,
  FunctionCallback,
} from './model';

export interface IFunctionRegistry {
  get(name: string): FunctionDefinition | undefined;
  register(def: FunctionDefinition): void;
  registerFunction(name: string, evaluate: FunctionCallback): void;
  registerFunction(name: string, arity: FunctionArity, evaluate: FunctionCallback): void;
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

  registerFunction(name: string, evaluate: FunctionCallback): void;
  registerFunction(name: string, arity: FunctionArity, evaluate: FunctionCallback): void;
  registerFunction(
    name: string,
    arityOrEvaluate: FunctionArity | FunctionCallback,
    evaluate?: FunctionCallback,
  ): void {
    const arity = typeof arityOrEvaluate === 'function' ? 'variadic' : arityOrEvaluate;
    const callback = typeof arityOrEvaluate === 'function' ? arityOrEvaluate : evaluate;

    if (callback === undefined) {
      throw new Error(`Cannot register function "${name}": missing implementation`);
    }

    this.register({
      name,
      arity,
      evaluate: (args) => normalizeFunctionResult(callback(args)),
    });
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
              code: ErrorCode.EvalTypeMismatch,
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
              code: ErrorCode.EvalTypeMismatch,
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
              code: ErrorCode.EvalTypeMismatch,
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
              code: ErrorCode.EvalInvalidArguments,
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
              code: ErrorCode.EvalTypeMismatch,
              message: `ROUND expected numbers, got ${typeof x}, ${typeof digits}`,
            },
          };
        }
        const factor = Math.pow(10, digits);
        return { ok: true, value: Math.round(x * factor) / factor };
      },
    });

    // SUM(a, b, ...) - supports arrays from wildcards
    registry.register({
      name: 'SUM',
      arity: 'variadic',
      evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
        if (args.length === 0) {
          return {
            ok: false,
            error: {
              code: ErrorCode.EvalInvalidArguments,
              message: 'SUM expects at least 1 argument',
            },
          };
        }
        let total = 0;
        for (const arg of args) {
          if (Array.isArray(arg)) {
            for (const item of arg) {
              if (typeof item !== 'number') {
                return {
                  ok: false,
                  error: {
                    code: ErrorCode.EvalTypeMismatch,
                    message: `SUM expected numbers, got ${typeof item} in array`,
                  },
                };
              }
              total += item;
            }
          } else if (typeof arg === 'number') {
            total += arg;
          } else {
            return {
              ok: false,
              error: {
                code: ErrorCode.EvalTypeMismatch,
                message: `SUM expected numbers, got ${typeof arg}`,
              },
            };
          }
        }
        return { ok: true, value: total };
      },
    });

    // COUNT(array) - Count items in array or arguments
    registry.register({
      name: 'COUNT',
      arity: 'variadic',
      evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
        if (args.length === 0) {
          return {
            ok: false,
            error: {
              code: ErrorCode.EvalInvalidArguments,
              message: 'COUNT expects at least 1 argument',
            },
          };
        }
        let count = 0;
        for (const arg of args) {
          if (Array.isArray(arg)) {
            count += arg.length;
          } else {
            count += 1;
          }
        }
        return { ok: true, value: count };
      },
    });

    // AVG(array) - Average of numbers
    registry.register({
      name: 'AVG',
      arity: 'variadic',
      evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
        if (args.length === 0) {
          return {
            ok: false,
            error: {
              code: ErrorCode.EvalInvalidArguments,
              message: 'AVG expects at least 1 argument',
            },
          };
        }
        let total = 0;
        let count = 0;
        for (const arg of args) {
          if (Array.isArray(arg)) {
            for (const item of arg) {
              if (typeof item !== 'number') {
                return {
                  ok: false,
                  error: {
                    code: ErrorCode.EvalTypeMismatch,
                    message: `AVG expected numbers, got ${typeof item} in array`,
                  },
                };
              }
              total += item;
              count++;
            }
          } else if (typeof arg === 'number') {
            total += arg;
            count++;
          } else {
            return {
              ok: false,
              error: {
                code: ErrorCode.EvalTypeMismatch,
                message: `AVG expected numbers, got ${typeof arg}`,
              },
            };
          }
        }
        if (count === 0) {
          return {
            ok: false,
            error: {
              code: ErrorCode.EvalInvalidArguments,
              message: 'AVG cannot compute average of empty set',
            },
          };
        }
        return { ok: true, value: total / count };
      },
    });

    // IF(condition, trueValue, falseValue)
    registry.register({
      name: 'IF',
      arity: 3,
      evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
        const condition = args[0]!;
        const trueValue = args[1]!;
        const falseValue = args[2]!;
        if (typeof condition !== 'boolean') {
          return {
            ok: false,
            error: {
              code: ErrorCode.EvalTypeMismatch,
              message: `IF expected boolean condition, got ${typeof condition}`,
            },
          };
        }
        return { ok: true, value: condition ? trueValue : falseValue };
      },
    });

    return registry;
  }
}

function normalizeFunctionResult(
  result: EngineValue | EvalResult<EngineValue>,
): EvalResult<EngineValue> {
  if (isEvalResult(result)) {
    return result;
  }

  return { ok: true, value: result };
}

function isEvalResult(
  result: EngineValue | EvalResult<EngineValue>,
): result is EvalResult<EngineValue> {
  return typeof result === 'object' && result !== null && !Array.isArray(result) && 'ok' in result;
}
