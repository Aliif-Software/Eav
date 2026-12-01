import { ErrorCode } from '../constants';
import { allBuiltins } from './builtins';
import { EavProtocolError } from './errors';
import {
  FunctionMode,
  type FunctionArity,
  type FunctionCallback,
  type FunctionDefinition,
  type EvalResult,
  type EngineValue,
} from './model';

export interface IFunctionRegistry {
  get(name: string): FunctionDefinition | undefined;
  register(def: FunctionDefinition): void;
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
      throw new EavProtocolError(
        ErrorCode.RegistryFrozen,
        `Cannot register function "${def.name}": registry is frozen. ` +
          'Registration must occur before compile().',
      );
    }

    if (this.definitions.has(def.name)) {
      throw new EavProtocolError(
        ErrorCode.DuplicateFunction,
        `Function "${def.name}" is already registered`,
      );
    }

    this.definitions.set(def.name, def);
  }

  registerFunction(name: string, arity: FunctionArity, evaluate: FunctionCallback): void {
    this.register({
      name,
      arity,
      mode: FunctionMode.Eager,
      evaluate: (args) => normalizeFunctionResult(evaluate([...args])),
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
