import { CommandType, ResetMode, ResetScope, type ResetMode as ResetModeType } from '../constants';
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
  commit(): ChangeSet;
  rollback(): void;
  isActive(): boolean;
  applyCommand(command: ActionCommand): void;
  stageNode(path: string, node: ValueNode): void;
  stageDeletion(path: string): void;
  getPendingChanges(): Map<string, ValueNode>;
  getDeletedPaths(): Set<string>;
  setSchemaProvider(provider: () => EavSchema): void;
}

export class TransactionCoordinator implements ITransactionCoordinator {
  private active = false;
  private pendingChanges = new Map<string, ValueNode>();
  private deletedPaths = new Set<string>();
  private resetPaths = new Set<string>(); // Tracks paths reset to schema default
  private transactionId: string = '';
  private startTime: number = 0;
  private getSchema: (() => EavSchema) | null = null;

  constructor(
    private blackboard: IBlackboard,
    private generateId: () => string = () => Math.random().toString(36).substring(2, 15),
  ) {}

  setSchemaProvider(provider: () => EavSchema): void {
    this.getSchema = provider;
  }

  begin(): void {
    if (this.active) {
      throw new Error('Transaction already active');
    }
    this.active = true;
    this.pendingChanges.clear();
    this.deletedPaths.clear();
    this.transactionId = this.generateId();
    this.startTime = Date.now();
  }

  commit(): ChangeSet {
    if (!this.active) {
      throw new Error('No active transaction to commit');
    }

    // Apply pending changes to blackboard
    for (const [path, node] of this.pendingChanges) {
      this.blackboard.set(path, node);
    }

    // Handle deletions
    for (const path of this.deletedPaths) {
      this.blackboard.delete(path);
    }

    const changes: Record<string, EngineValue> = {};
    const errors: Record<string, EvalError> = {};

    // Build ChangeSet from pending changes
    for (const [path, node] of this.pendingChanges) {
      if (node.kind === 'value') {
        changes[path] = node.value;
      } else {
        errors[path] = node.error;
      }
    }

    // Include deletions (they don't go in changes or errors)
    const changeSet: ChangeSet = {
      transactionId: this.transactionId,
      timestamp: this.startTime,
      changes,
      errors,
      deletedPaths: Array.from(this.deletedPaths),
    };

    this.reset();
    return changeSet;
  }

  rollback(): void {
    if (!this.active) {
      throw new Error('No active transaction to rollback');
    }
    this.reset();
  }

  isActive(): boolean {
    return this.active;
  }

  applyCommand(command: ActionCommand): void {
    if (!this.active) {
      throw new Error('No active transaction');
    }

    switch (command.type) {
      case CommandType.SetValue:
        this.pendingChanges.set(command.path, {
          kind: 'value',
          value: command.payload,
        });
        this.deletedPaths.delete(command.path);
        break;

      case CommandType.Delete:
        this.deletedPaths.add(command.path);
        this.pendingChanges.delete(command.path);
        break;

      case CommandType.Reset:
        this.handleReset(command);
        break;

      case CommandType.PatchMetadata:
        // PATCH_METADATA is handled at engine level before transaction
        // If it reaches here, it's already validated
        if (command.payload.value !== undefined) {
          this.pendingChanges.set(command.path, {
            kind: 'value',
            value: command.payload.value,
          });
        }
        break;
    }
  }

  stageNode(path: string, node: ValueNode): void {
    if (!this.active) {
      throw new Error('No active transaction');
    }
    this.pendingChanges.set(path, node);
    this.deletedPaths.delete(path);
  }

  stageDeletion(path: string): void {
    if (!this.active) {
      throw new Error('No active transaction');
    }
    this.deletedPaths.add(path);
    this.pendingChanges.delete(path);
  }

  private handleReset(command: Extract<ActionCommand, { type: typeof CommandType.Reset }>): void {
    const scope = command.payload?.scope ?? ResetScope.Path;
    const mode = command.payload?.mode ?? ResetMode.ToSchemaDefault;

    if (scope === ResetScope.Path) {
      this.resetSinglePath(command.path, mode);
    } else {
      // SUBTREE - handle path and all descendants
      const prefix = command.path + '.';

      // Reset path itself
      this.resetSinglePath(command.path, mode);

      // Collect all descendant paths from multiple sources
      const descendantPaths = new Set<string>();

      // From blackboard (current state)
      const snapshot = this.blackboard.snapshot();
      for (const path of Object.keys(snapshot)) {
        if (path.startsWith(prefix)) {
          descendantPaths.add(path);
        }
      }

      // From pending changes
      for (const path of this.pendingChanges.keys()) {
        if (path.startsWith(prefix)) {
          descendantPaths.add(path);
        }
      }

      // From schema (critical for TO_SCHEMA_DEFAULT to restore deleted descendants)
      const schema = this.getSchema?.();
      if (schema) {
        for (const path of Object.keys(schema)) {
          if (path.startsWith(prefix)) {
            descendantPaths.add(path);
          }
        }
      }

      // Reset all collected descendants
      for (const path of descendantPaths) {
        this.resetSinglePath(path, mode);
      }
    }
  }

  private resetSinglePath(path: string, mode: ResetModeType): void {
    if (mode === ResetMode.Delete) {
      this.deletedPaths.add(path);
      this.pendingChanges.delete(path);
      this.resetPaths.delete(path);
    } else {
      // TO_SCHEMA_DEFAULT - restore schema default value
      const schema = this.getSchema?.();
      const field = schema?.[path];

      if (field?.value !== undefined) {
        // Restore to schema default
        this.pendingChanges.set(path, {
          kind: 'value',
          value: field.value,
        });
        this.deletedPaths.delete(path);
        this.resetPaths.add(path);
      } else {
        // No default value - delete the path
        this.deletedPaths.add(path);
        this.pendingChanges.delete(path);
        this.resetPaths.add(path);
      }
    }
  }

  getPendingChanges(): Map<string, ValueNode> {
    return new Map(this.pendingChanges);
  }

  getDeletedPaths(): Set<string> {
    return new Set(this.deletedPaths);
  }

  private reset(): void {
    this.active = false;
    this.pendingChanges.clear();
    this.deletedPaths.clear();
    this.resetPaths.clear();
    this.transactionId = '';
    this.startTime = 0;
  }
}
