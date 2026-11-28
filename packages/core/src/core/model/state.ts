import type { ActionCommand } from './command';
import type { EavSchema, EngineValue, EvalError, FieldValidationRule, ValueNode } from './value';

export interface ChangeSet {
  transactionId: string;
  timestamp: number;
  changes: Record<string, EngineValue>;
  errors: Record<string, EvalError>;
  deletedPaths: string[];
}

export interface EngineContext {
  id: string;
  getState(path: string): ValueNode | undefined;
  getSnapshot(): Readonly<Record<string, ValueNode>>;
  metadata: Record<string, unknown>;
  dispatch(command: ActionCommand): void;
}

export interface EavPlugin {
  name?: string;
  init(ctx: EngineContext): void;
  onCompile?(schema: EavSchema, ctx: EngineContext): void;
  beforeCommand?(command: ActionCommand, ctx: EngineContext): ActionCommand | void;
  afterTransaction?(changeSet: ChangeSet, ctx: EngineContext): void;
  onDestroy(): void;
}

export interface CompileOptions {
  /** Explicit schema version stamped onto ExportedEngineState. */
  schemaVersion?: string;
}

export interface IExecutionEngine {
  execute(commands: ActionCommand[]): ChangeSet;
}

/** Serialized engine state for persistence / rehydration after compile. */
export interface ExportedEngineState {
  version: 1;
  schemaVersion?: string;
  values: Record<string, EngineValue>;
  errors: Record<string, EvalError>;
}

/** Diagnostic snapshot for a single field path. */
export interface FieldExplanation {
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
