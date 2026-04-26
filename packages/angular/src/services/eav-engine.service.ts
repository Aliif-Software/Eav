import { Injectable, OnDestroy, Provider } from '@angular/core';
import { EavEngine, EavSchema, ChangeSet, ActionCommand, IBlackboard } from '@eav/core';
import { BehaviorSubject, Subject } from 'rxjs';

/**
 * Injectable service wrapping the EAV Engine for Angular. Manages engine lifecycle and exposes
 * reactive state via RxJS.
 */
@Injectable({
  providedIn: 'root',
})
export class EavEngineService implements OnDestroy {
  private engine: EavEngine | null = null;
  private stateSubject = new BehaviorSubject<Record<string, unknown>>({});
  private destroy$ = new Subject<void>();

  /** Observable of the current form state */
  public state$ = this.stateSubject.asObservable();

  /** Observable of change sets from the engine */
  private changeSubject = new Subject<ChangeSet>();
  public changes$ = this.changeSubject.asObservable();

  /** Initialize the engine with a schema */
  public compile(schema: EavSchema): void {
    if (this.engine) {
      this.engine.destroy();
    }

    this.engine = new EavEngine();
    this.engine.compile(schema);

    // Subscribe to engine changes
    this.engine.subscribe((changeSet: ChangeSet) => {
      this.changeSubject.next(changeSet);
      this.updateState();
    });

    this.updateState();
  }

  /** Get engine blackboard */
  public getBlackboard(): IBlackboard | null {
    if (!this.engine) {
      return null;
    }
    return this.engine.getBlackboard();
  }

  /** Get current state snapshot */
  public getState(): Record<string, unknown> {
    if (!this.engine) {
      return {};
    }
    return this.engine.getBlackboard().snapshot();
  }

  /** Get current schema snapshot */
  public getSchema(): EavSchema {
    if (!this.engine) {
      return {};
    }
    return this.engine.getSchema();
  }

  /** Get value at specific path */
  public getValue(path: string): unknown {
    const state = this.getState();
    const node = state[path];
    if (node && typeof node === 'object' && 'kind' in node) {
      const nodeObj = node as { kind: string; value?: unknown };
      if (nodeObj.kind === 'value') {
        return nodeObj.value;
      }
    }
    return undefined;
  }

  /** Dispatch a command to the engine */
  public dispatch(command: ActionCommand): void {
    if (!this.engine) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    this.engine.dispatch(command);
  }

  /** Set value at a specific path */
  public setValue(path: string, value: unknown): void {
    this.dispatch({
      path,
      type: 'SET_VALUE',
      payload: value as any,
      origin: 'USER',
    });
  }

  /** Batch multiple commands */
  public batch(fn: (dispatch: (cmd: ActionCommand) => void) => void): void {
    if (!this.engine) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    this.engine.batch(fn);
  }

  /** Check if engine is compiled */
  public isCompiled(): boolean {
    return this.engine !== null;
  }

  /** Append item to a collection */
  public appendItem(collectionPath: string, overrides?: Record<string, unknown>): void {
    if (!this.engine) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    this.engine.appendItem(collectionPath, overrides as Record<string, any>);
  }

  /** Remove item from a collection */
  public removeItem(collectionPath: string, index: number): void {
    if (!this.engine) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    this.engine.removeItem(collectionPath, index);
  }

  /** Evaluate visibility rules for all fields */
  public evaluateVisibility(): Record<string, boolean> {
    if (!this.engine) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    return this.engine.evaluateVisibility();
  }

  private updateState(): void {
    this.stateSubject.next(this.getState());
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    if (this.engine) {
      this.engine.destroy();
    }
  }
}

/** Factory provider for creating service instances with initial schema */
export function provideEavEngine(schema?: EavSchema): Provider[] {
  return [
    EavEngineService,
    {
      provide: 'EAV_SCHEMA',
      useValue: schema,
    },
  ];
}
