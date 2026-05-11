import { allBuiltins } from './builtins';
import {
  FunctionDefinition,
  EngineValue,
  FunctionArity,
  FunctionCallback,
  EvalResult,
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

  static createWithBuiltins(): FunctionRegistry {
    const registry = new FunctionRegistry();
    for (const def of allBuiltins) {
      registry.register(def);
    }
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
