import {
  DestroyRef,
  Injectable,
  Injector,
  OnDestroy,
  Provider,
  WritableSignal,
  computed,
  inject,
  signal,
  untracked,
} from '@angular/core';
import {
  FieldTree,
  REQUIRED,
  ValidationError,
  applyEach,
  disabled,
  emailError,
  form,
  hidden,
  metadata,
  readonly,
  requiredError,
  validate,
} from '@angular/forms/signals';
import { EavField, EngineValue } from '@eav/core';
import { Subscription } from 'rxjs';

import { EavFieldType, EavValidationRule } from '../constants';
import {
  NgEavField,
  NgEavSchema,
  SchemaTransform,
  SchemaTransformOptions,
} from '../schema-transform';
import { EavEngineService } from './eav-engine.service';

export type EavFormValue = string | number | boolean | null;
export type EavFormModel = Record<string, EavFormValue>;
export type EavSignalForm = FieldTree<EavFormModel>;
export type EavSignalField = FieldTree<EavFormValue, string>;
export type EavFormStatus = 'VALID' | 'INVALID' | 'PENDING' | 'DISABLED';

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

  private rawSetModel!: (value: EavFormModel) => void;
  private readonly modelSignal: WritableSignal<EavFormModel> = this.createSyncedModelSignal();
  private readonly formSignal = signal<EavSignalForm | null>(null);
  private readonly readonlySignal = signal(false);
  private readonly disabledSignal = signal(false);
  private readonly schemaVersionSignal = signal(0);

  private uiSchema?: NgEavSchema;
  private compiledSchema?: NgEavSchema;
  private isSyncing = false;
  private transformOptions: SchemaTransformOptions = {};
  private engineSub: Subscription | null = null;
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

  public getUiSchema(): NgEavSchema | undefined {
    return this.uiSchema;
  }

  public setReadonly(isReadonly: boolean): void {
    this.readonlySignal.set(isReadonly);
  }

  public isReadonly(): boolean {
    return this.readonlySignal();
  }

  public setDisabled(isDisabled: boolean): void {
    this.disabledSignal.set(isDisabled);
  }

  public isDisabled(): boolean {
    return this.disabledSignal();
  }

  /** Optional registry for named collection item schemas. */
  public setTransformOptions(options: SchemaTransformOptions): void {
    this.transformOptions = options;
  }

  public createForm(schema: NgEavSchema): EavSignalForm {
    const transformer = new SchemaTransform(this.transformOptions);
    const result = transformer.transform(schema);
    this.uiSchema = result.uiSchema;

    const schemaChanged = !this.engineService.isCompiled() || this.compiledSchema !== schema;
    if (schemaChanged) {
      this.engineService.compile(result.coreSchema, { schemaVersion: result.schemaVersion });
      this.compiledSchema = schema;
    }

    this.isSyncing = true;
    try {
      this.rawSetModel(this.buildModelFromEngine());
      this.schemaVersionSignal.update((v) => v + 1);
    } finally {
      this.isSyncing = false;
    }

    if (!this.formSignal()) {
      const fieldTree = form<EavFormModel>(
        this.modelSignal,
        (rootPath) => {
          disabled(rootPath, { when: () => this.disabledSignal() });
          readonly(rootPath, { when: () => this.readonlySignal() });

          applyEach(rootPath, (fieldPath) => {
            disabled(fieldPath, {
              when: (ctx) =>
                this.disabledSignal() ||
                (this.readonlySignal() && this.requiresDisabledForReadonly(ctx.key())),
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
              return this.isFieldRequired(ctx.key());
            });
            validate(fieldPath, (ctx) => {
              this.engineService.version();
              this.schemaVersionSignal();
              return this.evaluateFieldErrors(ctx.key(), ctx.value());
            });
          });
        },
        { injector: this.resolveFormInjector(), name: 'eav' },
      );

      this.formSignal.set(fieldTree);

      this.engineSub = this.engineService.state$.subscribe(() => {
        if (!this.isSyncing && this.uiSchema) {
          this.syncFromEngine();
        }
      });
    }

    return this.formSignal()!;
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
    const child = (f as Record<string, EavSignalField | undefined>)[canonicalPath];
    return child ?? null;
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
    } else {
      this.engineService.setValue(canonicalPath, value);
    }
  }

  public hasError(canonicalPath: string): boolean {
    const field = this.getField(canonicalPath);
    if (!field) return false;
    const state = field();
    return state.invalid() && (state.touched() || state.dirty());
  }

  public getErrors(canonicalPath: string): readonly ValidationError.WithFieldTree[] {
    const field = this.getField(canonicalPath);
    return field ? field().errors() : [];
  }

  public markAllTouched(): void {
    this.formSignal()?.().markAsTouched();
  }

  public getControlName(canonicalPath: string): string {
    return this.toSafeKey(canonicalPath);
  }

  private createSyncedModelSignal(): WritableSignal<EavFormModel> {
    const base = signal<EavFormModel>({});
    const rawSet = base.set.bind(base);
    this.rawSetModel = rawSet;

    base.set = (nextModel: EavFormModel) => {
      rawSet(nextModel);
      if (!this.isSyncing) {
        this.syncToEngine(nextModel);
      }
    };

    base.update = (updateFn: (current: EavFormModel) => EavFormModel) => {
      const nextModel = updateFn(untracked(base));
      base.set(nextModel);
    };

    return base;
  }

  private buildModelFromEngine(): EavFormModel {
    const engineSchema = this.engineService.getSchema();
    const model: EavFormModel = {};

    for (const [canonicalPath, coreField] of Object.entries(engineSchema)) {
      if (!coreField.rule && !coreField.collection) {
        model[canonicalPath] = this.getEffectiveEngineValue(canonicalPath, coreField);
      }
    }

    return model;
  }

  private getEffectiveEngineValue(path: string, coreField?: EavField): EavFormValue {
    const raw = this.engineService.getValue(path);
    if (raw !== undefined) {
      return this.normalizeModelValue(path, raw as EngineValue);
    }
    const field = coreField ?? this.engineService.getSchema()[path];
    if (field?.value !== undefined) {
      return this.normalizeModelValue(path, field.value);
    }
    return this.getDefaultModelValue(path);
  }

  private getDefaultModelValue(path: string): EavFormValue {
    const uiField = this.uiSchema ? this.resolveUiField(this.uiSchema, path) : undefined;
    if (uiField?.type === EavFieldType.Number) return null;
    if (uiField?.type === EavFieldType.Checkbox) return false;
    return '';
  }

  private normalizeModelValue(path: string, value: unknown): EavFormValue {
    const uiField = this.uiSchema ? this.resolveUiField(this.uiSchema, path) : undefined;
    if (uiField?.type === EavFieldType.Number) {
      if (value === null || value === '' || value === undefined) return null;
      if (typeof value === 'number') return Number.isNaN(value) ? null : value;
      if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Number(value);
        return Number.isNaN(parsed) ? null : parsed;
      }
      return null;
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

  private requiresDisabledForReadonly(path: string): boolean {
    if (!this.uiSchema) return false;
    const uiField = this.resolveUiField(this.uiSchema, path);
    return (
      uiField?.type === EavFieldType.Select ||
      uiField?.type === EavFieldType.Checkbox ||
      uiField?.type === EavFieldType.Radio
    );
  }

  private isFieldVisibleSafe(path: string): boolean {
    if (!this.engineService.isCompiled()) return true;
    try {
      return this.engineService.isFieldVisible(path);
    } catch {
      return true;
    }
  }

  private isFieldRequired(path: string): boolean {
    const validations = this.getValidationsForPath(path);
    return validations.some((v) => v.rule.trim() === EavValidationRule.Required);
  }

  private getValidationsForPath(
    path: string,
  ): Array<{ rule: string; message: string; severity?: 'error' | 'warning' }> {
    const authoringField = this.uiSchema ? this.resolveUiField(this.uiSchema, path) : undefined;
    const coreField = this.engineService.getSchema()[path];
    return authoringField?.validations ?? coreField?.validations ?? [];
  }

  private evaluateFieldErrors(
    path: string,
    rawValue: EavFormValue,
  ): ValidationError.WithoutFieldTree[] | undefined {
    if (!this.engineService.isCompiled()) return undefined;
    const validations = this.getValidationsForPath(path);
    if (validations.length === 0) return undefined;

    const errors: ValidationError.WithoutFieldTree[] = [];

    for (const validation of validations) {
      const rule = validation.rule.trim();
      const severity = validation.severity ?? 'error';
      if (severity === 'warning') {
        continue;
      }

      if (rule === EavValidationRule.Required) {
        const empty =
          rawValue === null ||
          rawValue === undefined ||
          rawValue === '' ||
          rawValue === false ||
          (typeof rawValue === 'number' && Number.isNaN(rawValue));
        if (empty) {
          errors.push(requiredError({ message: validation.message }));
        }
        continue;
      }

      if (rule === EavValidationRule.Email) {
        if (rawValue === null || rawValue === undefined || rawValue === '') {
          continue;
        }
        const ok = typeof rawValue === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawValue);
        if (!ok) {
          errors.push(emailError({ message: validation.message }));
        }
        continue;
      }

      const engineValue = this.coerceEngineValue(path, rawValue);
      const result = this.engineService.validateFieldValue(path, engineValue);
      const matching = result.errors.find((e) => e.rule.trim() === rule);
      if (matching) {
        errors.push({ kind: 'eav', message: validation.message });
        if (/value\s*>\s*/.test(rule) || /value\s*<\s*/.test(rule)) {
          errors.push({ kind: 'eavRange', message: validation.message });
        }
      }
    }

    return errors.length > 0 ? errors : undefined;
  }

  private coerceEngineValue(path: string, value: unknown): EngineValue {
    if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      if (this.uiSchema) {
        const fieldDef = this.resolveUiField(this.uiSchema, path);
        if (fieldDef?.type === EavFieldType.Number) {
          if (value === '' || value === null) return null;
          if (typeof value === 'string' && value.trim() !== '') {
            const n = Number(value);
            return Number.isNaN(n) ? value : n;
          }
        }
        if (fieldDef?.type === EavFieldType.Checkbox) {
          return Boolean(value);
        }
      }
      return value as EngineValue;
    }
    if (Array.isArray(value)) {
      return value as EngineValue;
    }
    if (value === undefined) {
      return null;
    }
    return String(value);
  }

  private syncToEngine(values: EavFormModel): void {
    if (!this.engineService.isCompiled()) return;
    this.isSyncing = true;
    try {
      this.engineService.batch((dispatch) => {
        for (const [path, value] of Object.entries(values)) {
          const currentEffective = this.getEffectiveEngineValue(path);
          const nextEffective = this.normalizeModelValue(path, value);
          if (!Object.is(currentEffective, nextEffective)) {
            dispatch({
              type: 'SET_VALUE',
              path,
              payload: this.coerceEngineValue(path, value),
            });
          }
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
    const normalizedPath = path.replace(/\[\d+\]/g, '');
    const parts = normalizedPath.split('.');

    let current: NgEavField | undefined;
    let currentFields = schema.fields;

    for (const part of parts) {
      current = currentFields[part];
      if (!current) return undefined;

      if (current.collection?.itemSchema && typeof current.collection.itemSchema === 'object') {
        currentFields = current.collection.itemSchema.fields;
      } else if (current.fields) {
        currentFields = current.fields;
      }
    }

    return current;
  }

  private toSafeKey(canonicalPath: string): string {
    return canonicalPath.replace(/\./g, '__').replace(/\[/g, '_').replace(/\]/g, '_');
  }

  private resolveFormInjector(): Injector {
    const base = this.injector;
    const fallbackDestroyRef: DestroyRef = {
      destroyed: false,
      onDestroy: (cb: () => void) => {
        this.destroyCallbacks.push(cb);
        return () => {};
      },
    };
    const fallbackScheduler = {
      notify: () => {},
      add: (handle: { run?: () => void }) => handle.run?.(),
      schedule: () => {},
      remove: () => {},
      flush: () => {},
    };

    return {
      get<T>(token: unknown, notFoundValue?: T, options?: unknown): T {
        try {
          const val = (base.get as (t: unknown, n?: unknown, o?: unknown) => T)(
            token,
            notFoundValue,
            options,
          );
          if (val !== undefined) return val;
        } catch {
          // Fallback for bare StaticInjector in headless unit tests
        }
        const tokenName =
          typeof token === 'function'
            ? token.name
            : typeof token === 'object' && token !== null
              ? String(token)
              : '';
        if (token === DestroyRef || tokenName.includes('DestroyRef')) {
          return fallbackDestroyRef as unknown as T;
        }
        if (
          tokenName.includes('ChangeDetectionScheduler') ||
          tokenName.includes('EffectScheduler')
        ) {
          return fallbackScheduler as unknown as T;
        }
        if (tokenName.includes('APP_ID')) {
          return 'eav' as unknown as T;
        }
        return notFoundValue as T;
      },
    };
  }

  ngOnDestroy(): void {
    for (const cb of this.destroyCallbacks.splice(0)) {
      cb();
    }
    this.engineSub?.unsubscribe();
    this.engineSub = null;
  }
}
