import {
  Injectable,
  Injector,
  OnDestroy,
  Provider,
  Signal,
  WritableSignal,
  computed,
  inject,
  signal,
  untracked,
} from '@angular/core';
import {
  Field,
  FieldState,
  REQUIRED,
  ValidationError,
  applyEach,
  disabled,
  form,
  hidden,
  metadata,
  readonly,
  validate,
} from '@angular/forms/signals';
import { EavField } from '@eav/core';

import { EavFieldType } from '../constants';
import {
  NgEavField,
  NgEavSchema,
  SchemaTransform,
  SchemaTransformOptions,
} from '../schema-transform';
import { EavEngineService } from './eav-engine.service';
import { createFallbackInjector } from './eav-form-injector';
import { EavFormValidation } from './eav-form-validation';
import type {
  EavFormModel,
  EavFormStatus,
  EavFormValue,
  EavSignalField,
  EavSignalForm,
} from './eav-form.types';

export type {
  EavFormModel,
  EavFormStatus,
  EavFormValue,
  EavSignalField,
  EavSignalForm,
} from './eav-form.types';

const READONLY_DISABLED_TYPES = new Set<string>([
  EavFieldType.Select,
  EavFieldType.Checkbox,
  EavFieldType.Radio,
]);

/** Form-scoped providers. Provide on the host component that declares `<eav-form>`. */
export function provideEavForm(): Provider[] {
  return [EavEngineService, EavFormService];
}

/**
 * Bridges the EAV Engine with Angular 22 Signal Forms (`@angular/forms/signals`).
 *
 * Uses a flat canonical path record (`EavFormModel`) as the `FieldTree` model signal, avoiding
 * `FormGroup` dot-splitting, control diffing, and manual `updateValueAndValidity` loops.
 */
@Injectable()
export class EavFormService implements OnDestroy {
  private readonly engineService = inject(EavEngineService);
  private readonly injector = inject(Injector);
  private readonly validation = new EavFormValidation({
    isCompiled: () => this.engineService.isCompiled(),
    resolveField: (path) => this.resolveField(path),
    getCoreField: (path) => this.engineService.getSchema()[path],
    validateFieldValue: (path, value) => this.engineService.validateFieldValue(path, value),
    toNumberOrNull: (value) => this.toNumberOrNull(value),
  });

  private rawSetModel!: (value: EavFormModel) => void;
  private readonly modelSignal: WritableSignal<EavFormModel> = this.createSyncedModelSignal();
  private readonly formSignal = signal<EavSignalForm | null>(null);
  private readonly readonlySignal = signal(false);
  private readonly disabledSignal = signal(false);
  private readonly schemaVersionSignal = signal(0);

  private readonlySource: Signal<boolean> | null = null;
  private disabledSource: Signal<boolean> | null = null;

  private uiSchema?: NgEavSchema;
  private compiledSchema?: NgEavSchema;
  private isSyncing = false;
  private transformOptions: SchemaTransformOptions = {};
  private unsubState: (() => void) | null = null;
  private readonly destroyCallbacks: Array<() => void> = [];

  /** Computed signal of the current Signal Form model values. */
  public readonly value = computed<EavFormModel>(() => this.modelSignal());

  /** Computed signal of the aggregate Signal Form validation status. */
  public readonly status = computed<EavFormStatus>(() => {
    const f = this.formSignal();
    if (!f) return 'DISABLED';
    const state = f();
    if (state.disabled()) return 'DISABLED';
    if (state.pending()) return 'PENDING';
    if (state.invalid()) return 'INVALID';
    return 'VALID';
  });

  /** Computed signal indicating whether the entire Signal Form is valid. */
  public readonly valid = computed<boolean>(() => this.formSignal()?.().valid() ?? false);

  /** Computed signal indicating whether the Signal Form has any validation errors. */
  public readonly invalid = computed<boolean>(() => this.formSignal()?.().invalid() ?? false);

  /** Bind host component Signal inputs directly without imperative effect() calls. */
  public bindHostInputs(inputs: { readonly?: Signal<boolean>; disabled?: Signal<boolean> }): void {
    if (inputs.readonly) this.readonlySource = inputs.readonly;
    if (inputs.disabled) this.disabledSource = inputs.disabled;
  }

  public getUiSchema(): NgEavSchema | undefined {
    return this.uiSchema;
  }

  public resolveField(canonicalPath: string): NgEavField | undefined {
    if (!this.uiSchema) return undefined;
    return this.resolveUiField(this.uiSchema, canonicalPath);
  }

  public setReadonly(isReadonly: boolean): void {
    this.readonlySignal.set(isReadonly);
  }

  public isReadonly(): boolean {
    return this.readonlySignal() || (this.readonlySource?.() ?? false);
  }

  public setDisabled(isDisabled: boolean): void {
    this.disabledSignal.set(isDisabled);
  }

  public isDisabled(): boolean {
    return this.disabledSignal() || (this.disabledSource?.() ?? false);
  }

  /** Optional registry for named collection item schemas. */
  public setTransformOptions(options: SchemaTransformOptions): void {
    this.transformOptions = options;
  }

  public createForm(schema: NgEavSchema): EavSignalForm {
    return untracked(() => {
      this.compileSchemaIfChanged(schema);
      this.refreshModelFromEngine();
      return this.ensureFormInitialized();
    });
  }

  public getForm(): EavSignalForm | null {
    return this.formSignal();
  }

  /** Retrieve the Signal Form `FieldTree` for an editable canonical path. */
  public getField(canonicalPath: string): EavSignalField | null {
    const f = this.formSignal();
    if (!f) return null;
    const model = untracked(this.modelSignal);
    if (!Object.prototype.hasOwnProperty.call(model, canonicalPath)) {
      return null;
    }
    return f[canonicalPath] ?? null;
  }

  /**
   * Typed accessor for string-valued controls (`text`, `email`, `date`, `textarea`, `select`,
   * `radio`).
   */
  public getStringField(canonicalPath: string): Field<string, string> | null {
    const field = this.getField(canonicalPath);
    if (!field) return null;
    return () => field() as FieldState<string, string>;
  }

  /** Typed accessor for numeric controls (`number`). */
  public getNumberField(canonicalPath: string): Field<number | null, string> | null {
    const field = this.getField(canonicalPath);
    if (!field) return null;
    return () => field() as FieldState<number | null, string>;
  }

  /** Typed accessor for boolean controls (`checkbox`). */
  public getBooleanField(canonicalPath: string): Field<boolean, string> | null {
    const field = this.getField(canonicalPath);
    if (!field) return null;
    return () => field() as FieldState<boolean, string>;
  }

  /** Check whether an editable field exists in the Signal Form. */
  public hasField(canonicalPath: string): boolean {
    return this.getField(canonicalPath) !== null;
  }

  public getFieldValue(canonicalPath: string): unknown {
    return this.engineService.getValue(canonicalPath);
  }

  public setFieldValue(canonicalPath: string, value: EavFormValue): void {
    const field = this.getField(canonicalPath);
    if (field) {
      field().value.set(value);
      return;
    }
    this.engineService.setValue(canonicalPath, value);
  }

  public hasError(canonicalPath: string): boolean {
    const field = this.getField(canonicalPath);
    if (!field) return false;
    const state = field();
    return state.invalid() && (state.touched() || state.dirty());
  }

  public getErrors(canonicalPath: string): readonly ValidationError.WithFieldTree[] {
    return this.getField(canonicalPath)?.().errors() ?? [];
  }

  public markAllTouched(): void {
    this.formSignal()?.().markAsTouched();
  }

  public getControlName(canonicalPath: string): string {
    return this.toSafeKey(canonicalPath);
  }

  public isFieldVisibleSafe(path: string): boolean {
    if (!this.engineService.isCompiled()) return true;
    try {
      return this.engineService.isFieldVisible(path);
    } catch {
      return true;
    }
  }

  private compileSchemaIfChanged(schema: NgEavSchema): void {
    const result = new SchemaTransform(this.transformOptions).transform(schema);
    this.uiSchema = result.uiSchema;

    const schemaChanged = !this.engineService.isCompiled() || this.compiledSchema !== schema;
    if (!schemaChanged) return;

    this.engineService.compile(result.coreSchema, { schemaVersion: result.schemaVersion });
    this.compiledSchema = schema;
  }

  private refreshModelFromEngine(): void {
    this.isSyncing = true;
    try {
      this.rawSetModel(this.buildModelFromEngine());
      this.schemaVersionSignal.update((v) => v + 1);
    } finally {
      this.isSyncing = false;
    }
  }

  private ensureFormInitialized(): EavSignalForm {
    const existing = this.formSignal();
    if (existing) return existing;

    const fieldTree = this.createSignalForm();
    this.formSignal.set(fieldTree);

    this.unsubState = this.engineService.onStateChange(() => {
      if (this.isSyncing || !this.uiSchema) return;
      this.syncFromEngine();
    });

    return fieldTree;
  }

  private createSignalForm(): EavSignalForm {
    return form<EavFormModel>(
      this.modelSignal,
      (rootPath) => {
        disabled(rootPath, { when: () => this.isDisabled() });
        readonly(rootPath, { when: () => this.isReadonly() });

        applyEach(rootPath, (fieldPath) => {
          disabled(fieldPath, {
            when: (ctx) =>
              this.isDisabled() ||
              (this.isReadonly() && this.requiresDisabledForReadonly(ctx.key())),
          });
          hidden(fieldPath, {
            when: (ctx) => {
              this.engineService.version();
              this.schemaVersionSignal();
              return !this.isFieldVisibleSafe(ctx.key());
            },
          });
          metadata(fieldPath, REQUIRED, (ctx) => {
            this.schemaVersionSignal();
            return this.validation.isFieldRequired(ctx.key());
          });
          validate(fieldPath, (ctx) => {
            this.engineService.version();
            this.schemaVersionSignal();
            return this.validation.evaluateFieldErrors(ctx.key(), ctx.value());
          });
        });
      },
      { injector: this.resolveFormInjector(), name: 'eav' },
    );
  }

  private createSyncedModelSignal(): WritableSignal<EavFormModel> {
    const base = signal<EavFormModel>({});
    const rawSet = base.set.bind(base);
    this.rawSetModel = rawSet;

    base.set = (nextModel: EavFormModel) => {
      rawSet(nextModel);
      if (this.isSyncing) return;
      this.syncToEngine(nextModel);
    };

    base.update = (updateFn: (current: EavFormModel) => EavFormModel) => {
      base.set(updateFn(untracked(base)));
    };

    return base;
  }

  private buildModelFromEngine(): EavFormModel {
    const engineSchema = this.engineService.getSchema();
    const model: EavFormModel = {};

    for (const [canonicalPath, coreField] of Object.entries(engineSchema)) {
      if (coreField.rule || coreField.collection) continue;
      model[canonicalPath] = this.getEffectiveEngineValue(canonicalPath, coreField);
    }

    return model;
  }

  private getEffectiveEngineValue(path: string, coreField?: EavField): EavFormValue {
    const raw = this.engineService.getValue(path);
    if (raw !== undefined) {
      return this.normalizeModelValue(path, raw);
    }
    const field = coreField ?? this.engineService.getSchema()[path];
    if (field?.value !== undefined) {
      return this.normalizeModelValue(path, field.value);
    }
    return this.getDefaultModelValue(path);
  }

  private getDefaultModelValue(path: string): EavFormValue {
    const uiField = this.resolveField(path);
    if (uiField?.type === EavFieldType.Number) return null;
    if (uiField?.type === EavFieldType.Checkbox) return false;
    return '';
  }

  private normalizeModelValue(path: string, value: unknown): EavFormValue {
    const uiField = this.resolveField(path);
    if (uiField?.type === EavFieldType.Number) {
      return this.toNumberOrNull(value);
    }
    if (uiField?.type === EavFieldType.Checkbox) {
      return Boolean(value);
    }
    if (value === null || value === undefined) {
      return '';
    }
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      return value;
    }
    return String(value);
  }

  private toNumberOrNull(value: unknown): number | null {
    if (value === null || value === '' || value === undefined) return null;
    if (typeof value === 'number') return Number.isNaN(value) ? null : value;
    if (typeof value !== 'string' || value.trim() === '') return null;
    const parsed = Number(value);
    return Number.isNaN(parsed) ? null : parsed;
  }

  private requiresDisabledForReadonly(path: string): boolean {
    const type = this.resolveField(path)?.type;
    return Boolean(type && READONLY_DISABLED_TYPES.has(type));
  }

  private syncToEngine(values: EavFormModel): void {
    if (!this.engineService.isCompiled()) return;
    this.isSyncing = true;
    try {
      this.engineService.batch((dispatch) => {
        for (const [path, value] of Object.entries(values)) {
          const currentEffective = this.getEffectiveEngineValue(path);
          const nextEffective = this.normalizeModelValue(path, value);
          if (Object.is(currentEffective, nextEffective)) continue;

          dispatch({
            type: 'SET_VALUE',
            path,
            payload: this.validation.coerceEngineValue(path, value),
          });
        }
      });
      this.rawSetModel(this.buildModelFromEngine());
    } finally {
      this.isSyncing = false;
    }
  }

  private syncFromEngine(): void {
    if (!this.uiSchema) return;
    this.isSyncing = true;
    try {
      this.rawSetModel(this.buildModelFromEngine());
    } finally {
      this.isSyncing = false;
    }
  }

  private resolveUiField(schema: NgEavSchema, path: string): NgEavField | undefined {
    const parts = path.replace(/\[\d+\]/g, '').split('.');
    let current: NgEavField | undefined;
    let currentFields: Record<string, NgEavField> | undefined = schema.fields;

    for (const part of parts) {
      if (!currentFields) return undefined;
      current = currentFields[part];
      if (!current) return undefined;

      const itemSchema: NgEavSchema | string | undefined = current.collection?.itemSchema;
      currentFields =
        itemSchema && typeof itemSchema === 'object' ? itemSchema.fields : current.fields;
    }

    return current;
  }

  private toSafeKey(canonicalPath: string): string {
    return canonicalPath.replace(/\./g, '__').replace(/\[/g, '_').replace(/\]/g, '_');
  }

  private resolveFormInjector(): Injector {
    return createFallbackInjector(this.injector, this.destroyCallbacks);
  }

  ngOnDestroy(): void {
    for (const cb of this.destroyCallbacks.splice(0)) {
      cb();
    }
    this.unsubState?.();
    this.unsubState = null;
  }
}
