import { Injectable, OnDestroy, Provider, signal } from '@angular/core';
import {
  ActionCommand,
  AuthoringSchema,
  ChangeSet,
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
} from '@eav/core';
import { BehaviorSubject, Subject } from 'rxjs';

/**
 * Injectable service wrapping the EAV engine for Angular with Signal and Observable state streams.
 * Scope per form host via `providers: provideEavForm()` or `provideEavEngine()`.
 */
@Injectable()
export class EavEngineService implements OnDestroy {
  private engine: EavEngineWithValidation | null = null;
  private readonly stateSubject = new BehaviorSubject<Record<string, unknown>>({});
  private readonly destroy$ = new Subject<void>();
  private readonly validationSubject = new BehaviorSubject<ValidationResult[]>([]);
  private readonly changeSubject = new Subject<ChangeSet>();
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
    const node = this.getState()[path] as { kind?: string; value?: unknown } | undefined;
    if (node?.kind !== 'value') return undefined;
    return node.value;
  }

  public dispatch(command: ActionCommand): void {
    this.requireEngine().dispatch(command);
  }

  public setValue(path: string, value: EngineValue): void {
    this.dispatch({
      path,
      type: 'SET_VALUE',
      payload: value,
      origin: 'USER',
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
  }

  ngOnDestroy(): void {
    this.disposeCurrentEngine();
    this.destroy$.next();
    this.destroy$.complete();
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
