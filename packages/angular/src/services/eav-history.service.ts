import {
  EngineHistory,
  type EavEngineWithValidation,
  type ExportedEngineState,
} from '@aliifsoftware/eav-core';
import { Injectable, OnDestroy, inject } from '@angular/core';

import { EavEngineService } from './eav-engine.service';

@Injectable()
export class EavHistoryService implements OnDestroy {
  private readonly engineService = inject(EavEngineService);
  private history: EngineHistory | null = null;
  private engine: EavEngineWithValidation | null = null;

  attach(): void {
    this.ensure();
  }

  canUndo(): boolean {
    return this.ensure()?.canUndo() ?? false;
  }

  canRedo(): boolean {
    return this.ensure()?.canRedo() ?? false;
  }

  depth(): { undo: number; redo: number } {
    return this.ensure()?.depth() ?? { undo: 0, redo: 0 };
  }

  undo(): boolean {
    return this.ensure()?.undo() ?? false;
  }

  redo(): boolean {
    return this.ensure()?.redo() ?? false;
  }

  clear(): void {
    this.ensure()?.clear();
  }

  migrate(
    transform: (state: ExportedEngineState) => ExportedEngineState,
    policy: { kind: 'clear' } | { kind: 'transform' },
  ): void {
    this.ensure()?.migrate(transform, policy);
  }

  ngOnDestroy(): void {
    this.history?.detach();
    this.history = null;
    this.engine = null;
  }

  private ensure(): EngineHistory | null {
    const engine = this.engineService.getEngine();
    if (!engine) return null;
    if (this.engine !== engine) {
      this.history?.detach();
      this.history = new EngineHistory(engine);
      this.history.attach();
      this.engine = engine;
    }
    return this.history;
  }
}
