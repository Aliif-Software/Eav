import type { ErrorCode } from '../../constants';

export type Primitive = number | string | boolean | null;
export type EngineValue = Primitive | EngineValue[];

export interface EvalError {
  code: ErrorCode;
  message: string;
  path?: string;
  dependencyPath?: string;
}

export type ValueNode = { kind: 'value'; value: EngineValue } | { kind: 'error'; error: EvalError };
export type EvalResult<T> = { ok: true; value: T } | { ok: false; error: EvalError };

export interface IBlackboard {
  get(path: string): ValueNode | undefined;
  set(path: string, node: ValueNode): void;
  delete(path: string): void;
  snapshot(): Readonly<Record<string, ValueNode>>;
}

export type PrecisionMode = 'STANDARD' | 'DECIMAL' | 'SCIENTIFIC';

export interface FieldValidationRule {
  rule: string;
  message: string;
  severity?: 'error' | 'warning';
}

export interface EavField {
  value?: EngineValue;
  rule?: string;
  precision?: PrecisionMode;
  validations?: FieldValidationRule[];
  visibility?: { rule: string };
  collection?: {
    itemSchema: Record<string, EavField>;
  };
}

export type EavSchema = Record<string, EavField>;
