import { ErrorCode, MigrationPolicyKind } from '../constants';
import type { ChangeSet, ExportedEngineState, IEavEngine } from './model';

export type MigrationPolicy =
  | { readonly kind: typeof MigrationPolicyKind.Clear }
  | {
      readonly kind: typeof MigrationPolicyKind.Transform;
      readonly transform: (state: ExportedEngineState) => ExportedEngineState;
    };

export interface HistorySnapshot {
  readonly version: number;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly depth: { undo: number; redo: number };
}

export interface EngineHistoryOptions {
  /** Max undo steps retained (default 50). */
  maxDepth?: number;
  /**
   * When true (default), snapshot after every subscribe emission. Disable and call `checkpoint()`
   * manually for coarser history.
   */
  autoCheckpoint?: boolean;
}

/**
 * Snapshot-based undo/redo stack over `exportState()` and `importState()`. Attach after calling
 * `compile()`, and call `detach()` when disposing the form.
 */
export class EngineHistory {
  private undoStack: ExportedEngineState[] = [];
  private redoStack: ExportedEngineState[] = [];
  private unsub: (() => void) | null = null;
  private unsubCompile: (() => void) | null = null;
  private readonly listeners = new Set<() => void>();
  private snapshotVersion = 0;
  private snapshot: HistorySnapshot = {
    version: 0,
    canUndo: false,
    canRedo: false,
    depth: { undo: 0, redo: 0 },
  };
  private applying = false;
  private manuallyAttached = false;
  private readonly maxDepth: number;
  private readonly autoCheckpoint: boolean;

  constructor(
    private readonly engine: IEavEngine,
    options: EngineHistoryOptions = {},
  ) {
    this.maxDepth = options.maxDepth ?? 50;
    this.autoCheckpoint = options.autoCheckpoint !== false;
  }

  /** Start recording. Captures initial baseline snapshot. */
  attach(): void {
    if (!this.engine.isCompiled()) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    this.detach();
    this.resetBaseline();
    this.manuallyAttached = true;
    this.ensureEngineSubscription();
    this.refresh();
  }

  detach(): void {
    this.unsub?.();
    this.unsub = null;
    this.unsubCompile?.();
    this.unsubCompile = null;
    this.manuallyAttached = false;
  }

  /** Subscribe to history state changes. The engine subscription is managed automatically. */
  subscribe(listener: () => void): () => void {
    if (this.engine.isCompiled() && this.undoStack.length === 0) {
      this.resetBaseline();
      this.ensureEngineSubscription();
      this.refresh();
    } else {
      this.ensureEngineSubscription();
    }
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && !this.manuallyAttached) this.detach();
    };
  }

  getSnapshot(): HistorySnapshot {
    return this.snapshot;
  }

  private resetBaseline(): void {
    this.undoStack = [this.engine.exportState()];
    this.redoStack = [];
  }

  private ensureEngineSubscription(): void {
    if (!this.autoCheckpoint || this.unsub) return;
    this.unsubCompile = this.engine.subscribeToCompiles(() => {
      if (!this.engine.isCompiled() || this.undoStack.length > 0) return;
      this.resetBaseline();
      this.refresh();
    });
    this.unsub = this.engine.subscribe((cs: ChangeSet) => {
      if (this.applying) return;
      if (
        Object.keys(cs.changes).length === 0 &&
        cs.deletedPaths.length === 0 &&
        Object.keys(cs.errors).length === 0
      ) {
        return;
      }
      if (this.undoStack.length === 0 && this.engine.isCompiled()) {
        this.resetBaseline();
        this.refresh();
        return;
      }
      this.pushCheckpoint();
      this.refresh();
    });
  }

  private refresh(): void {
    this.snapshotVersion++;
    this.snapshot = {
      version: this.snapshotVersion,
      canUndo: this.canUndo(),
      canRedo: this.canRedo(),
      depth: this.depth(),
    };
    for (const listener of this.listeners) listener();
  }

  /** Manual checkpoint (useful when autoCheckpoint is false). */
  checkpoint(): void {
    if (!this.engine.isCompiled()) return;
    this.pushCheckpoint();
    this.refresh();
  }

  canUndo(): boolean {
    return this.undoStack.length > 1;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(): boolean {
    if (!this.canUndo()) return false;
    const current = this.undoStack[this.undoStack.length - 1];
    const previous = this.undoStack[this.undoStack.length - 2];
    if (!current || !previous) return false;
    this.apply(previous);
    this.undoStack.pop();
    this.redoStack.push(current);
    this.refresh();
    return true;
  }

  redo(): boolean {
    if (!this.canRedo()) return false;
    const next = this.redoStack[this.redoStack.length - 1];
    if (!next) return false;
    this.apply(next);
    this.redoStack.pop();
    this.undoStack.push(next);
    this.refresh();
    return true;
  }

  migrate(policy: MigrationPolicy): void {
    if (policy.kind === MigrationPolicyKind.Clear) {
      this.clear();
      return;
    }
    const transform = policy.transform;
    this.undoStack = this.undoStack.map(transform);
    this.redoStack = this.redoStack.map(transform);
    this.refresh();
  }

  clear(): void {
    this.undoStack = this.engine.isCompiled() ? [this.engine.exportState()] : [];
    this.redoStack = [];
    this.refresh();
  }

  depth(): { undo: number; redo: number } {
    return {
      undo: Math.max(0, this.undoStack.length - 1),
      redo: this.redoStack.length,
    };
  }

  private pushCheckpoint(): void {
    const snap = this.engine.exportState();
    this.undoStack.push(snap);
    if (this.undoStack.length > this.maxDepth + 1) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  private assertVersion(state: ExportedEngineState): void {
    const current = this.engine.getSchemaVersion();
    if (current !== state.schemaVersion) {
      throw new Error(ErrorCode.HistorySchemaVersionMismatch);
    }
  }

  private apply(state: ExportedEngineState): void {
    this.assertVersion(state);
    this.applying = true;
    try {
      this.engine.importState(state);
    } finally {
      this.applying = false;
    }
  }
}
