import {
  CommandType,
  ErrorCode,
  ResetMode,
  ResetScope,
  TransactionConstant,
  type ResetMode as ResetModeType,
} from '../constants';
import { EavProtocolError } from './errors';
import {
  IBlackboard,
  ValueNode,
  ActionCommand,
  ChangeSet,
  EvalError,
  EngineValue,
  EavSchema,
} from './model';

export interface ITransactionCoordinator {
  begin(): void;
  beginPreview(): void;
  beginNested(): void;
  commit(): ChangeSet;
  buildPreviewChangeSet(): ChangeSet;
  rollback(): void;
  isActive(): boolean;
  getDepth(): number;
  applyCommand(command: ActionCommand): void;
  stageNode(path: string, node: ValueNode, structural?: boolean): void;
  stageDeletion(path: string): void;
  getPendingNode(path: string): ValueNode | undefined;
  getPendingChanges(): Map<string, ValueNode>;
  getDeletedPaths(): Set<string>;
  getTransactionId(): string;
  setSchemaProvider(provider: () => EavSchema): void;
}

interface FrameState {
  pendingChanges: Map<string, ValueNode>;
  deletedPaths: Set<string>;
  resetPaths: Set<string>;
  structuralPaths: Set<string>;
  transactionId: string;
  startTime: number;
}

export function cloneEvalError(error: EvalError): EvalError {
  return {
    ...error,
    ...(error.dependencyChain !== undefined ? { dependencyChain: [...error.dependencyChain] } : {}),
  };
}

function cloneNode(node: ValueNode): ValueNode {
  if (node.kind === 'value') {
    return { kind: 'value', value: cloneValue(node.value) };
  }
  return { kind: 'error', error: cloneEvalError(node.error) };
}

export function cloneValue(value: EngineValue): EngineValue {
  if (Array.isArray(value)) {
    return value.map(cloneValue);
  }
  const runtimeValue: unknown = value;
  if (runtimeValue !== null && typeof runtimeValue === 'object') {
    if (runtimeValue instanceof Date) {
      return new Date(runtimeValue.getTime()) as unknown as EngineValue;
    }
    const copy: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(runtimeValue)) {
      copy[key] = cloneValue(entry as EngineValue);
    }
    return copy as unknown as EngineValue;
  }
  return value;
}

export function valuesEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (left instanceof Date || right instanceof Date) {
    return (
      left instanceof Date && right instanceof Date && Object.is(left.getTime(), right.getTime())
    );
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, i) => valuesEqual(item, right[i]));
  }
  if (Array.isArray(left) || Array.isArray(right)) return false;
  if (left !== null && right !== null && typeof left === 'object' && typeof right === 'object') {
    if (Object.getPrototypeOf(left) !== Object.getPrototypeOf(right)) return false;
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    return (
      leftKeys.length === rightKeys.length &&
      leftKeys.every(
        (key) =>
          Object.hasOwn(right, key) &&
          valuesEqual(
            (left as Record<string, unknown>)[key],
            (right as Record<string, unknown>)[key],
          ),
      )
    );
  }
  return false;
}

export function nodeEquals(left: ValueNode | undefined, right: ValueNode | undefined): boolean {
  if (left === right) return true;
  if (!left || !right || left.kind !== right.kind) return false;
  if (left.kind === 'value' && right.kind === 'value') {
    return valuesEqual(left.value, right.value);
  }
  if (left.kind === 'error' && right.kind === 'error') {
    return (
      left.error.code === right.error.code &&
      left.error.message === right.error.message &&
      left.error.path === right.error.path &&
      left.error.dependencyPath === right.error.dependencyPath &&
      left.error.phase === right.error.phase &&
      left.error.rowKey === right.error.rowKey &&
      valuesEqual(left.error.dependencyChain, right.error.dependencyChain)
    );
  }
  return false;
}

function snapshotFrame(frame: FrameState): FrameState {
  return {
    pendingChanges: new Map(
      Array.from(frame.pendingChanges, ([path, node]) => [path, cloneNode(node)]),
    ),
    deletedPaths: new Set(frame.deletedPaths),
    resetPaths: new Set(frame.resetPaths),
    structuralPaths: new Set(frame.structuralPaths),
    transactionId: frame.transactionId,
    startTime: frame.startTime,
  };
}

/**
 * Nested-batch transaction coordinator for the real EavEngine. Only the outermost frame writes to
 * the blackboard and produces a ChangeSet (I1). Inner failure restores its savepoint without
 * disturbing the outer frame (I3).
 */
export class TransactionCoordinator implements ITransactionCoordinator {
  private txDepth = 0;
  private frame: FrameState | null = null;
  private readonly savepoints: FrameState[] = [];
  private getSchema: (() => EavSchema) | null = null;

  constructor(
    private blackboard: IBlackboard,
    private generateId: () => string = () => Math.random().toString(36).substring(2, 15),
    private clock: () => number = () => Date.now(),
  ) {}

  setSchemaProvider(provider: () => EavSchema): void {
    this.getSchema = provider;
  }

  begin(): void {
    if (this.isActive()) {
      throw new EavProtocolError(ErrorCode.TransactionAlreadyActive, 'Transaction already active');
    }
    this.beginNested();
  }

  /** Starts an isolated dry-run frame without consuming the engine ID generator. */
  beginPreview(): void {
    if (this.isActive()) {
      throw new EavProtocolError(ErrorCode.TransactionAlreadyActive, 'Transaction already active');
    }
    this.frame = {
      pendingChanges: new Map(),
      deletedPaths: new Set(),
      resetPaths: new Set(),
      structuralPaths: new Set(),
      transactionId: TransactionConstant.PreviewId,
      startTime: this.clock(),
    };
    this.savepoints.push(snapshotFrame(this.frame));
    this.txDepth = 1;
  }

  /** Starts a nested frame; only the outermost caller should use begin(). */
  beginNested(): void {
    if (this.txDepth === 0) {
      this.frame = {
        pendingChanges: new Map(),
        deletedPaths: new Set(),
        resetPaths: new Set(),
        structuralPaths: new Set(),
        transactionId: this.generateId(),
        startTime: this.clock(),
      };
    }
    const frame = this.requireFrame();
    this.savepoints.push(snapshotFrame(frame));
    this.txDepth += 1;
  }

  commit(): ChangeSet {
    if (this.txDepth === 0) {
      throw new EavProtocolError(ErrorCode.NoActiveTransaction, 'No active transaction to commit');
    }
    const frame = this.requireFrame();
    this.savepoints.pop();
    this.txDepth -= 1;
    if (this.txDepth > 0) return this.emptyChangeSet(frame);

    const changeSet = this.buildChangeSetFromFrame(frame, true);
    this.resetFrame();
    return changeSet;
  }

  /** Computes the ChangeSet for the active frame without mutating the blackboard. */
  buildPreviewChangeSet(): ChangeSet {
    if (this.txDepth === 0) {
      throw new EavProtocolError(ErrorCode.NoActiveTransaction, 'No active transaction');
    }
    return this.buildChangeSetFromFrame(this.requireFrame(), false);
  }

  private buildChangeSetFromFrame(frame: FrameState, applyToBlackboard: boolean): ChangeSet {
    const changes: Record<string, EngineValue> = {};
    const errors: Record<string, EvalError> = {};
    for (const [path, node] of frame.pendingChanges) {
      const existing = this.blackboard.get(path);
      if (!frame.structuralPaths.has(path) && nodeEquals(existing, node)) {
        continue;
      }
      if (applyToBlackboard) {
        this.blackboard.set(path, node);
      }
      if (node.kind === 'value') changes[path] = cloneValue(node.value);
      else errors[path] = cloneEvalError(node.error);
    }
    if (applyToBlackboard) {
      for (const path of frame.deletedPaths) this.blackboard.delete(path);
    }

    return {
      transactionId: frame.transactionId,
      timestamp: frame.startTime,
      changes,
      errors,
      deletedPaths: Array.from(frame.deletedPaths),
      visibilityChanges: {},
    };
  }

  rollback(): void {
    if (this.txDepth === 0) {
      throw new EavProtocolError(
        ErrorCode.NoActiveTransaction,
        'No active transaction to rollback',
      );
    }
    const savepoint = this.savepoints.pop();
    this.txDepth -= 1;
    if (savepoint && this.txDepth > 0) this.frame = savepoint;
    if (this.txDepth === 0) this.resetFrame();
  }

  isActive(): boolean {
    return this.txDepth > 0;
  }

  getDepth(): number {
    return this.txDepth;
  }

  getTransactionId(): string {
    return this.frame?.transactionId ?? '';
  }

  applyCommand(command: ActionCommand): void {
    if (!this.isActive()) {
      throw new EavProtocolError(ErrorCode.NoActiveTransaction, 'No active transaction');
    }
    if (command.type === CommandType.SetValue) {
      if (this.isNoOpSetValue(command)) return;
      this.pendingChanges().set(command.path, {
        kind: 'value',
        value: cloneValue(command.payload),
      });
      this.deletedPaths().delete(command.path);
      return;
    }
    switch (command.type) {
      case CommandType.Delete:
        this.deletedPaths().add(command.path);
        this.pendingChanges().delete(command.path);
        break;
      case CommandType.Reset:
        this.handleReset(command);
        break;
      case CommandType.PatchMetadata:
        if (command.payload.value !== undefined) {
          this.pendingChanges().set(command.path, {
            kind: 'value',
            value: cloneValue(command.payload.value),
          });
        }
        break;
    }
  }

  stageNode(path: string, node: ValueNode, structural: boolean = false): void {
    if (!this.isActive()) {
      throw new EavProtocolError(ErrorCode.NoActiveTransaction, 'No active transaction');
    }
    const frame = this.requireFrame();
    frame.pendingChanges.set(path, cloneNode(node));
    frame.deletedPaths.delete(path);
    if (structural) frame.structuralPaths.add(path);
  }

  stageDeletion(path: string): void {
    if (!this.isActive()) {
      throw new EavProtocolError(ErrorCode.NoActiveTransaction, 'No active transaction');
    }
    this.deletedPaths().add(path);
    this.pendingChanges().delete(path);
  }

  getPendingNode(path: string): ValueNode | undefined {
    return this.frame?.pendingChanges.get(path);
  }

  getPendingChanges(): Map<string, ValueNode> {
    return new Map(this.frame?.pendingChanges ?? []);
  }

  getDeletedPaths(): Set<string> {
    return new Set(this.frame?.deletedPaths ?? []);
  }

  private requireFrame(): FrameState {
    if (!this.frame) throw new Error('Internal invariant violation: missing transaction frame');
    return this.frame;
  }

  private pendingChanges(): Map<string, ValueNode> {
    return this.requireFrame().pendingChanges;
  }

  private deletedPaths(): Set<string> {
    return this.requireFrame().deletedPaths;
  }

  private emptyChangeSet(frame: FrameState): ChangeSet {
    return {
      transactionId: frame.transactionId,
      timestamp: frame.startTime,
      changes: {},
      errors: {},
      deletedPaths: [],
      visibilityChanges: {},
    };
  }

  private isNoOpSetValue(
    command: Extract<ActionCommand, { type: typeof CommandType.SetValue }>,
  ): boolean {
    const frame = this.requireFrame();
    if (frame.deletedPaths.has(command.path)) return false;
    const staged = frame.pendingChanges.get(command.path);
    if (staged && staged.kind !== 'value') return false;
    const current = staged ?? this.blackboard.get(command.path);
    return current?.kind === 'value' && valuesEqual(current.value, command.payload);
  }

  private handleReset(command: Extract<ActionCommand, { type: typeof CommandType.Reset }>): void {
    const scope = command.payload?.scope ?? ResetScope.Path;
    const mode = command.payload?.mode ?? ResetMode.ToSchemaDefault;

    if (scope === ResetScope.Path) {
      this.resetSinglePath(command.path, mode);
      return;
    }

    const prefix = command.path + '.';
    const paths = new Set<string>([command.path]);
    const snapshot = this.blackboard.snapshot();
    for (const path of Object.keys(snapshot)) {
      if (path.startsWith(prefix)) paths.add(path);
    }
    for (const path of this.pendingChanges().keys()) {
      if (path.startsWith(prefix)) paths.add(path);
    }
    const schema = this.getSchema?.();
    if (schema) {
      for (const path of Object.keys(schema)) {
        if (path.startsWith(prefix)) paths.add(path);
      }
    }
    for (const path of paths) this.resetSinglePath(path, mode);
  }

  private resetSinglePath(path: string, mode: ResetModeType): void {
    if (mode === ResetMode.Delete) {
      this.deletedPaths().add(path);
      this.pendingChanges().delete(path);
      this.requireFrame().resetPaths.delete(path);
      return;
    }
    const field = this.getSchema?.()?.[path];
    if (field?.value !== undefined) {
      this.pendingChanges().set(path, { kind: 'value', value: cloneValue(field.value) });
      this.deletedPaths().delete(path);
      this.requireFrame().resetPaths.add(path);
    } else {
      this.deletedPaths().add(path);
      this.pendingChanges().delete(path);
      this.requireFrame().resetPaths.add(path);
    }
  }

  private resetFrame(): void {
    this.frame = null;
    this.savepoints.length = 0;
  }
}
