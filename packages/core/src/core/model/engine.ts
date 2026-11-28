import type { ActionCommand } from './command';
import type { FunctionArity, FunctionCallback, IFunctionRegistryView } from './function';
import type { ChangeSet, CompileOptions, ExportedEngineState, FieldExplanation } from './state';
import type { EavSchema, EngineValue, IBlackboard } from './value';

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
