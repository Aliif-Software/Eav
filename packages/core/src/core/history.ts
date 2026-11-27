import type { ChangeSet, ExportedEngineState, IEavEngine } from './model';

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
 * Undo/redo stack over `exportState` / `importState`. Attach after `compile()`; call `detach()` on
 * destroy.
 *
 * Limitations (v0.1): best for editable value changes. Structural collection undo is best-effort
 * via import rehydrate/prune — not a full audit log.
 */
export class EngineHistory {
  private undoStack: ExportedEngineState[] = [];
  private redoStack: ExportedEngineState[] = [];
  private unsub: (() => void) | null = null;
  private applying = false;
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
    this.undoStack = [this.engine.exportState()];
    this.redoStack = [];
    if (this.autoCheckpoint) {
      this.unsub = this.engine.subscribe((cs: ChangeSet) => {
        if (this.applying) return;
        // Ignore empty commits if any
        if (
          Object.keys(cs.changes).length === 0 &&
          cs.deletedPaths.length === 0 &&
          Object.keys(cs.errors).length === 0
        ) {
          return;
        }
        this.pushCheckpoint();
      });
    }
  }

  detach(): void {
    this.unsub?.();
    this.unsub = null;
  }

  /** Manual checkpoint (useful when autoCheckpoint is false). */
  checkpoint(): void {
    if (!this.engine.isCompiled()) return;
    this.pushCheckpoint();
  }

  canUndo(): boolean {
    return this.undoStack.length > 1;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(): boolean {
    if (!this.canUndo()) return false;
    const current = this.undoStack.pop()!;
    this.redoStack.push(current);
    const previous = this.undoStack[this.undoStack.length - 1]!;
    this.apply(previous);
    return true;
  }

  redo(): boolean {
    if (!this.canRedo()) return false;
    const next = this.redoStack.pop()!;
    this.undoStack.push(next);
    this.apply(next);
    return true;
  }

  clear(): void {
    this.undoStack = this.engine.isCompiled() ? [this.engine.exportState()] : [];
    this.redoStack = [];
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

  private apply(state: ExportedEngineState): void {
    this.applying = true;
    try {
      this.engine.importState(state);
    } finally {
      this.applying = false;
    }
  }
}
