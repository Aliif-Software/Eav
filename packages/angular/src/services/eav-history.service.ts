import {
  EngineHistory,
  type EavEngineWithValidation,
  type MigrationPolicy,
} from '@aliifsoftware/eav-core';
import {
  DestroyRef,
  Injectable,
  OnDestroy,
  Optional,
  Provider,
  computed,
  signal,
} from '@angular/core';

import { tryInjectOptional } from '../try-inject';
import { EavEngineService } from './eav-engine.service';

@Injectable()
export class EavHistoryService implements OnDestroy {
  private readonly destroyRef = tryInjectOptional(DestroyRef);
  private readonly engineService: EavEngineService;
  private history: EngineHistory | null = null;
  private engine: EavEngineWithValidation | null = null;
  private unsub: (() => void) | null = null;
  private unsubCompile: (() => void) | null = null;
  private unsubState: (() => void) | null = null;
  private destroyed = false;

  private readonly historyState = signal({
    canUndo: false,
    canRedo: false,
    depth: { undo: 0, redo: 0 },
  });

  readonly canUndo = computed(() => this.historyState().canUndo);
  readonly canRedo = computed(() => this.historyState().canRedo);
  readonly depth = computed(() => this.historyState().depth);

  /**
   * Accepts an explicit service so plain `new EavHistoryService(service)` works outside an Angular
   * injection context. With DI, the listeners are registered at construction time, so a history
   * created before `compile()` still attaches when the engine becomes available.
   */
  constructor(@Optional() explicitEngineService?: EavEngineService) {
    const engineService = explicitEngineService ?? tryInjectOptional(EavEngineService);
    if (!engineService) {
      throw new Error(
        'EavHistoryService requires an EavEngineService provider or an explicit instance.',
      );
    }
    this.engineService = engineService;

    if (this.engineService.isCompiled()) {
      this.ensure();
    }
    this.unsubCompile = this.engineService.onCompile(() => {
      this.ensure();
      this.refresh();
    });
    this.unsubState = this.engineService.onStateChange(() => this.refresh());
    this.destroyRef?.onDestroy(() => this.ngOnDestroy());
  }

  attach(): void {
    this.ensure();
  }

  undo(): boolean {
    const history = this.ensure();
    if (!history) return false;
    const result = history.undo();
    this.refresh();
    return result;
  }

  redo(): boolean {
    const history = this.ensure();
    if (!history) return false;
    const result = history.redo();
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
    if (this.destroyed) return;
    this.destroyed = true;
    this.unsub?.();
    this.unsub = null;
    this.unsubCompile?.();
    this.unsubCompile = null;
    this.unsubState?.();
    this.unsubState = null;
    this.history?.detach();
    this.history = null;
    this.engine = null;
  }

  private ensure(): EngineHistory | null {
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
    this.historyState.set({
      canUndo: snapshot?.canUndo ?? false,
      canRedo: snapshot?.canRedo ?? false,
      depth: snapshot?.depth ?? { undo: 0, redo: 0 },
    });
  }
}

/** Provider for a form-scoped `EavHistoryService` bound to the host's `EavEngineService`. */
export function provideEavHistory(): Provider {
  return {
    provide: EavHistoryService,
    useFactory: () => new EavHistoryService(),
  };
}
