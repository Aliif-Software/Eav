// Single source of truth for AST node types
export const AstNodeType = {
  Literal: 'Literal',
  Identifier: 'Identifier',
  UnaryExpression: 'UnaryExpression',
  BinaryExpression: 'BinaryExpression',
  MemberExpression: 'MemberExpression',
  IndexExpression: 'IndexExpression',
  WildcardExpression: 'WildcardExpression',
  CallExpression: 'CallExpression',
  ConditionalExpression: 'ConditionalExpression',
} as const;

export type AstNodeType = (typeof AstNodeType)[keyof typeof AstNodeType];

// Error codes
export const ErrorCode = {
  CompileUndefinedIdentifier: 'COMPILE_UNDEFINED_IDENTIFIER',
  CompileCycleDetected: 'COMPILE_CYCLE_DETECTED',
  CompileInvalidSyntax: 'COMPILE_INVALID_SYNTAX',
  CompileInvalidMetadata: 'COMPILE_INVALID_METADATA',
  CompileUnsupportedOperator: 'COMPILE_UNSUPPORTED_OPERATOR',
  EvalTypeMismatch: 'EVAL_TYPE_MISMATCH',
  EvalDivisionByZero: 'EVAL_DIVISION_BY_ZERO',
  EvalNullAccess: 'EVAL_NULL_ACCESS',
  EvalOutOfBounds: 'EVAL_OUT_OF_BOUNDS',
  EvalUndefinedRuntimeValue: 'EVAL_UNDEFINED_RUNTIME_VALUE',
  EvalUnknownFunction: 'EVAL_UNKNOWN_FUNCTION',
  EvalInvalidArguments: 'EVAL_INVALID_ARGUMENTS',
  EvalDynamicCycleDetected: 'EVAL_DYNAMIC_CYCLE_DETECTED',
  EvalInvalidArgument: 'EVAL_INVALID_ARGUMENT',
  EvalNullOperand: 'EVAL_NULL_OPERAND',
  EvalNumericOverflow: 'EVAL_NUMERIC_OVERFLOW',
  ParseMaxDepthExceeded: 'PARSE_MAX_DEPTH_EXCEEDED',
  MaxDerivationPassesExceeded: 'MAX_DERIVATION_PASSES_EXCEEDED',
  ReentrantTransaction: 'REENTRANT_TRANSACTION',
  HistorySchemaVersionMismatch: 'HISTORY_SCHEMA_VERSION_MISMATCH',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export const ValidationRuleName = {
  Required: 'required',
  RequiredTrue: 'requiredTrue',
  Email: 'email',
} as const;
export type ValidationRuleName = (typeof ValidationRuleName)[keyof typeof ValidationRuleName];

export const ResetMode = {
  ToSchemaDefault: 'TO_SCHEMA_DEFAULT',
  Delete: 'DELETE',
} as const;
export type ResetMode = (typeof ResetMode)[keyof typeof ResetMode];

export const ResetScope = {
  Path: 'PATH',
  Subtree: 'SUBTREE',
} as const;
export type ResetScope = (typeof ResetScope)[keyof typeof ResetScope];

export const CommandOrigin = {
  User: 'USER',
  System: 'SYSTEM',
  Ai: 'AI',
} as const;
export type CommandOrigin = (typeof CommandOrigin)[keyof typeof CommandOrigin];

export const FieldMetadataKey = {
  Value: 'value',
  Rule: 'rule',
  Precision: 'precision',
  Validations: 'validations',
  Visibility: 'visibility',
} as const;
export type FieldMetadataKey = (typeof FieldMetadataKey)[keyof typeof FieldMetadataKey];

// Commands
export const CommandType = {
  SetValue: 'SET_VALUE',
  Delete: 'DELETE',
  Reset: 'RESET',
  PatchMetadata: 'PATCH_METADATA',
  AppendItem: 'APPEND_ITEM',
  RemoveItem: 'REMOVE_ITEM',
} as const;

export type CommandType = (typeof CommandType)[keyof typeof CommandType];

// History migration policies
export const MigrationPolicyKind = {
  Clear: 'clear',
  Transform: 'transform',
} as const;
export type MigrationPolicyKind = (typeof MigrationPolicyKind)[keyof typeof MigrationPolicyKind];
