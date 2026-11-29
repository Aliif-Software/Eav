import {
  ActionCommand,
  AuthoringSchema,
  ChangeSet,
  CommandOrigin,
  CommandType,
  CompileOptions,
  CustomValidatorFn,
  EavEngineWithValidation,
  EavPlugin,
  EavSchema,
  EngineValue,
  ExportedEngineState,
  FieldExplanation,
  IBlackboard,
  SchemaTransformOptions,
  ValidationResult,
} from '@aliifsoftware/eav-core';
import { Injectable, OnDestroy, Provider, Signal, computed, signal } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';

/** A literal engine path, a path signal, or a lazy path getter. */
export type EavPathSource = string | Signal<string> | (() => string);

/**
 * Injectable service wrapping the EAV engine for Angular with Signal and Observable state streams.
 * Scope per form host via `providers: provideEavForm()` or `provideEavEngine()`.
 */
@Injectable()
export class EavEngineService implements OnDestroy {
  private engine: EavEngineWithValidation | null = null;
  private readonly stateSubject = new BehaviorSubject<Record<string, unknown>>({});
  private readonly validationSubject = new BehaviorSubject<ValidationResult[]>([]);
  private readonly changeSubject = new Subject<ChangeSet>();
  private readonly stateListeners = new Set<() => void>();
  private readonly compileListeners = new Set<() => void>();
  private unsubValidation: (() => void) | null = null;

  /** Signal of the current engine blackboard snapshot */
  public readonly state = signal<Record<string, unknown>>({});

  /** Signal of the current validation results */
  public readonly validations = signal<ValidationResult[]>([]);

  /** Monotonically increasing signal version bumped on every state/validation update */
  public readonly version = signal(0);

  /** Observable of the current form state */
  public readonly state$ = this.stateSubject.asObservable();

  /** Observable of change sets from the engine */
  public readonly changes$ = this.changeSubject.asObservable();

  /** Observable of validation results after each mutation */
  public readonly validations$ = this.validationSubject.asObservable();

  private readonly pendingValidators = new Map<string, CustomValidatorFn>();
  private readonly pendingPlugins: EavPlugin[] = [];

  /** Register a named custom validator (can be called before or after compile). */
  public registerValidator(name: string, validate: CustomValidatorFn): void {
    this.pendingValidators.set(name, validate);
    this.engine?.registerValidator(name, validate);
  }

  /** Register an engine plugin (can be called before or after compile). */
  public registerPlugin(plugin: EavPlugin): void {
    this.pendingPlugins.push(plugin);
    this.engine?.registerPlugin(plugin);
  }

  /** Initialize the engine with a flat EavSchema or versioned AuthoringSchema */
  public compile(
    schema: EavSchema | AuthoringSchema,
    options?: CompileOptions & SchemaTransformOptions,
  ): void {
    this.disposeCurrentEngine();

    const engine = new EavEngineWithValidation();
    for (const [name, fn] of this.pendingValidators) {
      engine.registerValidator(name, fn);
    }
    for (const plugin of this.pendingPlugins) {
      engine.registerPlugin(plugin);
    }
    engine.compile(schema, options);

    engine.subscribe((changeSet: ChangeSet) => {
      this.changeSubject.next(changeSet);
      this.updateState();
    });

    this.unsubValidation = engine.subscribeToValidations((results) => {
      this.validations.set(results);
      this.validationSubject.next(results);
    });

    this.engine = engine;

    const initialValidations = engine.validateAll();
    this.validations.set(initialValidations);
    this.validationSubject.next(initialValidations);
    this.updateState();
    for (const listener of this.compileListeners) listener();
  }

  public getBlackboard(): IBlackboard | null {
    return this.engine?.getBlackboard() ?? null;
  }

  public getState(): Record<string, unknown> {
    return this.engine?.getBlackboard().snapshot() ?? {};
  }

  public getSchema(): EavSchema {
    return this.engine?.getSchema() ?? {};
  }

  public getSchemaVersion(): string | undefined {
    return this.engine?.getSchemaVersion();
  }

  public getValue(path: string): unknown {
    const node = this.state()[path] as { kind?: string; value?: unknown } | undefined;
    if (node?.kind !== 'value') return undefined;
    return node.value;
  }

  /** Reactive selector for a raw engine value. */
  public selectValue(path: EavPathSource): Signal<EngineValue | undefined> {
    return computed(() => this.getValue(this.readPath(path)) as EngineValue | undefined);
  }

  /** Reactive selector for a numeric engine value with a fallback. */
  public selectNumber(path: EavPathSource, fallback = 0): Signal<number> {
    return computed(() => {
      const value = this.getValue(this.readPath(path));
      return typeof value === 'number' ? value : fallback;
    });
  }

  /** Reactive selector for a string engine value with a fallback. */
  public selectString(path: EavPathSource, fallback = ''): Signal<string> {
    return computed(() => {
      const value = this.getValue(this.readPath(path));
      return value === undefined || value === null ? fallback : String(value);
    });
  }

  /**
   * Indices present in a collection, highest first (matching engine removal order). Reads the
   * reactive state snapshot, so callers can wrap it in `computed()`.
   */
  public collectionIndices(collectionPath: string): number[] {
    const prefix = `${collectionPath}[`;
    const indices = new Set<number>();
    for (const path of Object.keys(this.state())) {
      if (!path.startsWith(prefix)) continue;
      const match = path.slice(prefix.length).match(/^(\d+)\]/);
      if (match?.[1]) indices.add(Number(match[1]));
    }
    return Array.from(indices).sort((a, b) => b - a);
  }

  /** Remove every item of a collection in one engine transaction. */
  public clearCollection(collectionPath: string): void {
    const indices = this.collectionIndices(collectionPath);
    if (indices.length === 0) return;
    this.batch((dispatch) => {
      for (const index of indices) {
        dispatch({ type: CommandType.RemoveItem, path: collectionPath, index });
      }
    });
  }

  /** Register a lightweight state-change callback and return its unsubscribe function. */
  public onStateChange(listener: () => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  /** Register a listener fired after each completed compile. */
  public onCompile(listener: () => void): () => void {
    this.compileListeners.add(listener);
    return () => this.compileListeners.delete(listener);
  }

  public dispatch(command: ActionCommand): void {
    this.requireEngine().dispatch(command);
  }

  public setValue(path: string, value: EngineValue): void {
    this.dispatch({
      path,
      type: CommandType.SetValue,
      payload: value,
      origin: CommandOrigin.User,
    });
  }

  public batch(fn: (dispatch: (cmd: ActionCommand) => void) => void): void {
    this.requireEngine().batch(fn);
  }

  public isCompiled(): boolean {
    return Boolean(this.engine?.isCompiled());
  }

  public appendItem(collectionPath: string, overrides?: Record<string, EngineValue>): void {
    this.requireEngine().appendItem(collectionPath, overrides);
  }

  public removeItem(collectionPath: string, index: number): void {
    this.requireEngine().removeItem(collectionPath, index);
  }

  public evaluateVisibility(): Record<string, boolean> {
    return this.requireEngine().evaluateVisibility();
  }

  public isFieldVisible(path: string): boolean {
    const engine = this.requireEngine() as EavEngineWithValidation & {
      isFieldVisible?: (fieldPath: string) => boolean;
    };
    if (typeof engine.isFieldVisible === 'function') {
      return engine.isFieldVisible(path);
    }
    return engine.evaluateVisibility()[path] !== false;
  }

  public validateAll(): ValidationResult[] {
    return this.engine?.validateAll() ?? [];
  }

  public validateField(path: string): ValidationResult | undefined {
    return this.engine?.validateField(path);
  }

  public validateFieldValue(path: string, value: EngineValue): ValidationResult {
    if (!this.engine) {
      return { path, valid: true, errors: [], warnings: [] };
    }
    return this.engine.validateFieldValue(path, value);
  }

  public explain(path: string): FieldExplanation | null {
    return this.engine?.explain(path) ?? null;
  }

  public exportState(): ExportedEngineState | null {
    return this.engine?.exportState() ?? null;
  }

  public importState(state: ExportedEngineState): void {
    this.requireEngine().importState(state);
  }

  /** Underlying engine for advanced integrations (read-only access preferred). */
  public getEngine(): EavEngineWithValidation | null {
    return this.engine;
  }

  private readPath(path: EavPathSource): string {
    return typeof path === 'string' ? path : path();
  }

  private requireEngine(): EavEngineWithValidation {
    if (!this.engine) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    return this.engine;
  }

  private disposeCurrentEngine(): void {
    if (!this.engine) return;
    this.unsubValidation?.();
    this.unsubValidation = null;
    this.engine.destroy();
    this.engine = null;
  }

  private updateState(): void {
    const nextSnapshot = this.getState();
    this.state.set(nextSnapshot);
    this.version.update((v) => v + 1);
    this.stateSubject.next(nextSnapshot);
    for (const listener of this.stateListeners) {
      listener();
    }
  }

  ngOnDestroy(): void {
    this.stateListeners.clear();
    this.compileListeners.clear();
    this.disposeCurrentEngine();
  }
}

/** Providers for a form-scoped engine (+ optional initial schema token). */
export function provideEavEngine(schema?: EavSchema): Provider[] {
  return [
    EavEngineService,
    {
      provide: 'EAV_SCHEMA',
      useValue: schema ?? null,
    },
  ];
}
