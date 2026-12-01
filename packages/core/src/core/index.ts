// Core types and interfaces
export * from './model';

// Core implementations
export { InMemoryBlackboard } from './blackboard';
export { TransactionCoordinator } from './transaction';
export type { ITransactionCoordinator } from './transaction';
export { FunctionRegistry } from './registry';
export type { IFunctionRegistry } from './registry';
export { allBuiltins } from './builtins';
export { EavEngine } from './engine';
export type { EngineOptions } from './engine';
export { EavProtocolError } from './errors';
export type { EngineErrorCode } from './errors';
export {
  getNextCollectionIndex,
  listCollectionIndices,
  syncCollectionWildcards,
} from './collection-runtime';
export { EngineHistory } from './history';
export type { EngineHistoryOptions, HistorySnapshot, MigrationPolicy } from './history';
export { applyMigrations, ensureDefault, renamePath } from './migration';
export type { MigrationResult, SchemaMigration } from './migration';
export {
  buildExportedState,
  buildFieldExplanation,
  existingCollectionIndices,
  findDependents,
  neededCollectionMaxIndex,
  presentCollectionIndices,
} from './state-io';
export { evaluateAllVisibility, evaluateFieldVisibility } from './visibility-runtime';
export type { VisibilityEvaluatorResolver } from './visibility-runtime';
export type { CompiledField } from './visibility-runtime';
