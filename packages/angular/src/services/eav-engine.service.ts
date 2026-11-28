import { Injectable, OnDestroy, Provider, signal } from '@angular/core';
import {
  EavEngineWithValidation,
  EavSchema,
  AuthoringSchema,
  CompileOptions,
  SchemaTransformOptions,
  CustomValidatorFn,
  EavPlugin,
  ChangeSet,
  ActionCommand,
  IBlackboard,
  EngineValue,
  ValidationResult,
  ExportedEngineState,
  FieldExplanation,
} from '@eav/core';
import { BehaviorSubject, Subject } from 'rxjs';

/**
 * Injectable service wrapping the EAV engine for Angular with Signal and Observable state streams.
 * Scope per form host via `providers: provideEavForm()` or `provideEavEngine()`.
 */
@Injectable()
export class EavEngineService implements OnDestroy {
  private engine: EavEngineWithValidation | null = null;
  private stateSubject = new BehaviorSubject<Record<string, unknown>>({});
  private destroy$ = new Subject<void>();
  private validationSubject = new BehaviorSubject<ValidationResult[]>([]);
  private unsubValidation: (() => void) | null = null;

  /** Signal of the current engine blackboard snapshot */
  public readonly state = signal<Record<string, unknown>>({});

  /** Signal of the current validation results */
  public readonly validations = signal<ValidationResult[]>([]);

  /** Monotonically increasing signal version bumped on every state/validation update */
  public readonly version = signal(0);

  /** Observable of the current form state */
  public state$ = this.stateSubject.asObservable();

  /** Observable of change sets from the engine */
  private changeSubject = new Subject<ChangeSet>();
  public changes$ = this.changeSubject.asObservable();

  /** Observable of validation results after each mutation */
  public validations$ = this.validationSubject.asObservable();

  private pendingValidators = new Map<string, CustomValidatorFn>();
  private pendingPlugins: EavPlugin[] = [];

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
    if (this.engine) {
      this.unsubValidation?.();
      this.engine.destroy();
    }

    this.engine = new EavEngineWithValidation();
    for (const [name, fn] of this.pendingValidators) {
      this.engine.registerValidator(name, fn);
    }
    for (const plugin of this.pendingPlugins) {
      this.engine.registerPlugin(plugin);
    }
    this.engine.compile(schema, options);

    this.engine.subscribe((changeSet: ChangeSet) => {
      this.changeSubject.next(changeSet);
      this.updateState();
    });

    this.unsubValidation = this.engine.subscribeToValidations((results) => {
      this.validations.set(results);
      this.validationSubject.next(results);
    });

    const initialValidations = this.engine.validateAll();
    this.validations.set(initialValidations);
    this.validationSubject.next(initialValidations);
    this.updateState();
  }

  public getBlackboard(): IBlackboard | null {
    if (!this.engine) {
      return null;
    }
    return this.engine.getBlackboard();
  }

  public getState(): Record<string, unknown> {
    if (!this.engine) {
      return {};
    }
    return this.engine.getBlackboard().snapshot();
  }

  public getSchema(): EavSchema {
    if (!this.engine) {
      return {};
    }
    return this.engine.getSchema();
  }

  public getSchemaVersion(): string | undefined {
    return this.engine?.getSchemaVersion();
  }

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

  public dispatch(command: ActionCommand): void {
    if (!this.engine) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    this.engine.dispatch(command);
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
    if (!this.engine) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    this.engine.batch(fn);
  }

  public isCompiled(): boolean {
    return this.engine !== null && this.engine.isCompiled();
  }

  public appendItem(collectionPath: string, overrides?: Record<string, EngineValue>): void {
    if (!this.engine) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    this.engine.appendItem(collectionPath, overrides);
  }

  public removeItem(collectionPath: string, index: number): void {
    if (!this.engine) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    this.engine.removeItem(collectionPath, index);
  }

  public evaluateVisibility(): Record<string, boolean> {
    if (!this.engine) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    return this.engine.evaluateVisibility();
  }

  public isFieldVisible(path: string): boolean {
    if (!this.engine) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    const engineWithVis = this.engine as EavEngineWithValidation & {
      isFieldVisible?: (fieldPath: string) => boolean;
    };
    if (typeof engineWithVis.isFieldVisible === 'function') {
      return engineWithVis.isFieldVisible(path);
    }
    return this.engine.evaluateVisibility()[path] !== false;
  }

  public validateAll(): ValidationResult[] {
    if (!this.engine) {
      return [];
    }
    return this.engine.validateAll();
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
    if (!this.engine) return null;
    return this.engine.explain(path);
  }

  public exportState(): ExportedEngineState | null {
    if (!this.engine) return null;
    return this.engine.exportState();
  }

  public importState(state: ExportedEngineState): void {
    if (!this.engine) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    this.engine.importState(state);
  }

  /** Underlying engine for advanced integrations (read-only access preferred). */
  public getEngine(): EavEngineWithValidation | null {
    return this.engine;
  }

  private updateState(): void {
    const nextSnapshot = this.getState();
    this.state.set(nextSnapshot);
    this.version.update((v) => v + 1);
    this.stateSubject.next(nextSnapshot);
  }

  ngOnDestroy(): void {
    this.unsubValidation?.();
    this.destroy$.next();
    this.destroy$.complete();
    if (this.engine) {
      this.engine.destroy();
    }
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
