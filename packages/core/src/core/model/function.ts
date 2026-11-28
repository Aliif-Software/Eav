import type { EngineValue, EvalResult } from './value';

export type FunctionArity = number | 'variadic';
export type FunctionCallback = (args: EngineValue[]) => EngineValue | EvalResult<EngineValue>;

export interface FunctionDefinition {
  name: string;
  arity: FunctionArity;
  evaluate(args: EngineValue[]): EvalResult<EngineValue>;
}

export interface IFunctionRegistryView {
  get(name: string): FunctionDefinition | undefined;
  isFrozen(): boolean;
}
