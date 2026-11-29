import {
  EngineHistory,
  type EavEngineWithValidation,
  type MigrationPolicy,
} from '@aliifsoftware/eav-core';
import { Injectable, OnDestroy, inject, signal } from '@angular/core';

import { EavEngineService } from './eav-engine.service';

@Injectable()
export class EavHistoryService implements OnDestroy {
  private readonly engineService = inject(EavEngineService);
  private history: EngineHistory | null = null;
  private engine: EavEngineWithValidation | null = null;
  private unsub: (() => void) | null = null;
  private unsubCompile: (() => void) | null = null;

  readonly canUndo = signal(false);
  readonly canRedo = signal(false);
  readonly depth = signal<{ undo: number; redo: number }>({ undo: 0, redo: 0 });

  attach(): void {
    this.ensure();
  }

  undo(): boolean {
    const result = this.ensure()?.undo() ?? false;
    this.refresh();
    return result;
  }

  redo(): boolean {
    const result = this.ensure()?.redo() ?? false;
    this.refresh();
    return result;
  }

  clear(): void {
    this.ensure()?.clear();
    this.refresh();
  }

  migrate(policy: MigrationPolicy): void {
    this.ensure()?.migrate(policy);
    this.refresh();
  }

  ngOnDestroy(): void {
    this.unsub?.();
    this.unsub = null;
    this.unsubCompile?.();
    this.unsubCompile = null;
    this.history?.detach();
    this.history = null;
    this.engine = null;
  }

  private ensure(): EngineHistory | null {
    if (!this.unsubCompile) {
      this.unsubCompile = this.engineService.onCompile(() => {
        this.ensure();
        this.refresh();
      });
    }
    const engine = this.engineService.getEngine();
    if (!engine) return null;
    if (this.engine !== engine) {
      this.unsub?.();
      this.history?.detach();
      this.history = new EngineHistory(engine);
      this.engine = engine;
      this.unsub = this.history.subscribe(() => this.refresh());
      this.refresh();
    }
    return this.history;
  }

  private refresh(): void {
    const snapshot = this.history?.getSnapshot();
    this.canUndo.set(snapshot?.canUndo ?? false);
    this.canRedo.set(snapshot?.canRedo ?? false);
    this.depth.set(snapshot?.depth ?? { undo: 0, redo: 0 });
  }
}
