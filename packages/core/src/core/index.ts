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
