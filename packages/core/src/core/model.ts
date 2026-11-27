import { ErrorCode, CommandType } from '../constants';

export type Primitive = number | string | boolean | null;
export type EngineValue = Primitive | EngineValue[];

export { ErrorCode };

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

export { CommandType };
export type CommandOrigin = 'USER' | 'SYSTEM' | 'AI';

export interface BaseCommand {
  path: string;
  origin?: CommandOrigin;
}

export interface SetValueCommand extends BaseCommand {
  type: 'SET_VALUE';
  payload: EngineValue;
}

export interface DeleteCommand extends BaseCommand {
  type: 'DELETE';
}

export interface ResetCommand extends BaseCommand {
  type: 'RESET';
  payload?: {
    scope?: 'PATH' | 'SUBTREE';
    mode?: 'TO_SCHEMA_DEFAULT' | 'DELETE';
  };
}

export interface PatchMetadataCommand extends BaseCommand {
  type: 'PATCH_METADATA';
  payload: Partial<Pick<EavField, 'value' | 'rule' | 'precision' | 'validations' | 'visibility'>>;
}

export interface AppendItemCommand extends BaseCommand {
  type: 'APPEND_ITEM';
  payload?: Record<string, EngineValue>;
}

export interface RemoveItemCommand extends BaseCommand {
  type: 'REMOVE_ITEM';
  index: number;
}

export type ActionCommand =
  | SetValueCommand
  | DeleteCommand
  | ResetCommand
  | PatchMetadataCommand
  | AppendItemCommand
  | RemoveItemCommand;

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

export interface IFunctionRegistryView {
  get(name: string): FunctionDefinition | undefined;
  isFrozen(): boolean;
}

export interface IEavEngine {
  registerFunction(name: string, evaluate: FunctionCallback): void;
  registerFunction(name: string, arity: FunctionArity, evaluate: FunctionCallback): void;
  compile(schema: EavSchema, options?: CompileOptions): void;
  getSchemaVersion(): string | undefined;
  dispatch(command: ActionCommand): ChangeSet;
  batch(fn: (dispatch: (cmd: ActionCommand) => void) => void): ChangeSet;
  execute(commands: ActionCommand[]): ChangeSet;
  subscribe(listener: (cs: ChangeSet) => void): () => void;
  destroy(): void;
  getBlackboard(): IBlackboard;
  getSchema(): EavSchema;
  getFunctionRegistry(): IFunctionRegistryView;
  isCompiled(): boolean;
  evaluateVisibility(): Record<string, boolean>;
  isFieldVisible(path: string): boolean;
  appendItem(collectionPath: string, overrides?: Record<string, EngineValue>): ChangeSet;
  removeItem(collectionPath: string, index: number): ChangeSet;
  explain(path: string): FieldExplanation;
  exportState(): ExportedEngineState;
  importState(state: ExportedEngineState): ChangeSet;
}

export type FunctionArity = number | 'variadic';
export type FunctionCallback = (args: EngineValue[]) => EngineValue | EvalResult<EngineValue>;

export interface FunctionDefinition {
  name: string;
  arity: FunctionArity;
  evaluate(args: EngineValue[]): EvalResult<EngineValue>;
}
