import { Injectable, OnDestroy, Provider, inject, signal } from '@angular/core';
import {
  FormGroup,
  FormControl,
  AbstractControl,
  ValidatorFn,
  ValidationErrors,
  AbstractControlOptions,
} from '@angular/forms';
import { EavField, EngineValue } from '@eav/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

import { EavValidationRule } from '../constants';
import {
  NgEavSchema,
  NgEavField,
  SchemaTransform,
  SchemaTransformOptions,
} from '../schema-transform';
import { EavEngineService } from './eav-engine.service';

/** Form-scoped providers. Prefer on the host that declares projected eav-field children. */
export function provideEavForm(): Provider[] {
  return [EavEngineService, EavFormService];
}

/**
 * Bridges EAV Engine with Angular Reactive Forms.
 *
 * Control names use safe keys (canonical paths with dots/brackets replaced) to avoid conflicts with
 * Angular's dot-notation path traversal in FormGroup.get().
 *
 * Validation uses the core engine expression evaluator (including `value` alias rules).
 */
@Injectable()
export class EavFormService implements OnDestroy {
  private readonly engineService = inject(EavEngineService);

  private readonly destroy$ = new Subject<void>();
  private readonly formSignal = signal<FormGroup | null>(null);
  private readonly readonlySignal = signal(false);
  private safeKeyToCanonical = new Map<string, string>();
  private canonicalToSafeKey = new Map<string, string>();
  private fieldPathMap = new Map<string, string>();
  private uiSchema?: NgEavSchema;
  private compiledSchema?: NgEavSchema;
  private isSyncing = false;
  private transformOptions: SchemaTransformOptions = {};

  public getUiSchema(): NgEavSchema | undefined {
    return this.uiSchema;
  }

  public setReadonly(readonly: boolean): void {
    this.readonlySignal.set(readonly);
  }

  public isReadonly(): boolean {
    return this.readonlySignal();
  }

  /** Optional registry for named collection item schemas. */
  public setTransformOptions(options: SchemaTransformOptions): void {
    this.transformOptions = options;
  }

  public createForm(schema: NgEavSchema): FormGroup {
    const transformer = new SchemaTransform(this.transformOptions);
    const result = transformer.transform(schema);
    this.uiSchema = result.uiSchema;
    this.fieldPathMap = result.pathMaps.toCanonical;

    const schemaChanged = !this.engineService.isCompiled() || this.compiledSchema !== schema;
    if (schemaChanged) {
      this.engineService.compile(result.coreSchema, { schemaVersion: result.schemaVersion });
      this.compiledSchema = schema;
    }

    this.safeKeyToCanonical.clear();
    this.canonicalToSafeKey.clear();

    const controls = this.buildControls(this.uiSchema);

    if (this.formSignal()) {
      this.applyControlDiff(controls, schemaChanged);
    } else {
      const group = new FormGroup(controls);
      this.formSignal.set(group);

      group.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((values) => {
        if (!this.isSyncing) this.syncToEngine(values as Record<string, unknown>);
      });

      this.engineService.state$.pipe(takeUntil(this.destroy$)).subscribe(() => {
        if (!this.isSyncing && this.uiSchema) this.syncFromEngine();
      });
    }

    return this.formSignal()!;
  }

  public getForm(): FormGroup | null {
    return this.formSignal();
  }

  public getFieldValue(canonicalPath: string): unknown {
    return this.engineService.getValue(canonicalPath);
  }

  public hasError(canonicalPath: string): boolean {
    const control = this.getControl(canonicalPath);
    return control ? control.invalid && (control.touched || control.dirty) : false;
  }

  public getErrors(canonicalPath: string): ValidationErrors | null {
    return this.getControl(canonicalPath)?.errors ?? null;
  }

  public getControl(canonicalPath: string): AbstractControl | null {
    const group = this.formSignal();
    if (!group) return null;
    return group.get(this.toSafeKey(canonicalPath));
  }

  public getControlName(canonicalPath: string): string {
    return this.toSafeKey(canonicalPath);
  }

  private buildControls(schema: NgEavSchema): Record<string, AbstractControl> {
    const engineSchema = this.engineService.getSchema();
    const controls: Record<string, AbstractControl> = {};

    Object.entries(engineSchema).forEach(([canonicalPath, coreField]) => {
      if (!coreField.rule && !coreField.collection) {
        const safeKey = this.toSafeKey(canonicalPath);
        this.safeKeyToCanonical.set(safeKey, canonicalPath);
        this.canonicalToSafeKey.set(canonicalPath, safeKey);

        const engineVal = this.engineService.getValue(canonicalPath);
        const initialValue = engineVal !== undefined ? engineVal : (coreField.value ?? null);
        const authoringField = this.resolveUiField(schema, canonicalPath);

        const options: AbstractControlOptions = {
          validators: this.createValidators(canonicalPath, authoringField, coreField),
        };
        controls[safeKey] = new FormControl(initialValue, options);
      }
    });

    return controls;
  }

  private applyControlDiff(
    nextControls: Record<string, AbstractControl>,
    replaceExisting: boolean = false,
  ): void {
    const group = this.formSignal();
    if (!group) return;

    Object.entries(nextControls).forEach(([key, control]) => {
      if (!group.contains(key)) {
        group.addControl(key, control, { emitEvent: false });
      } else if (replaceExisting) {
        group.setControl(key, control, { emitEvent: false });
      }
    });

    Object.keys(group.controls).forEach((key) => {
      if (!nextControls[key]) {
        group.removeControl(key, { emitEvent: false });
      }
    });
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

  private createValidators(
    canonicalPath: string,
    authoringField?: NgEavField,
    coreField?: EavField,
  ): ValidatorFn[] {
    const validations = authoringField?.validations ?? coreField?.validations;
    if (!validations || validations.length === 0) return [];

    return validations.map((v) => this.createEngineBackedValidator(canonicalPath, v));
  }

  /**
   * Validator backed by core engine rules so Angular and core stay consistent. Special-cases
   * required/email for empty-control UX; all other rules use evaluate.
   */
  private createEngineBackedValidator(
    path: string,
    validation: { rule: string; message: string; severity?: 'error' | 'warning' },
  ): ValidatorFn {
    const rule = validation.rule.trim();
    const severity = validation.severity ?? 'error';

    return (control: AbstractControl): ValidationErrors | null => {
      // Warnings never mark the control invalid
      if (severity === 'warning') {
        return null;
      }

      if (rule === EavValidationRule.Required) {
        const empty = control.value === null || control.value === undefined || control.value === '';
        return empty ? { required: true, eav: { message: validation.message, rule } } : null;
      }

      if (rule === EavValidationRule.Email) {
        if (control.value === null || control.value === undefined || control.value === '') {
          return null;
        }
        const ok =
          typeof control.value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(control.value);
        return ok ? null : { email: true, eav: { message: validation.message, rule } };
      }

      // Engine-backed expression (`value > 0`, path comparisons, etc.)
      const engineValue = this.coerceEngineValue(path, control.value);
      if (!this.engineService.isCompiled()) {
        return null;
      }

      const result = this.engineService.validateFieldValue(path, engineValue);
      const matching = result.errors.find((e) => e.rule.trim() === rule);
      if (!matching) return null;

      // Surface strict inequality distinctly for tests / UI
      const errors: ValidationErrors = {
        eav: { message: validation.message, rule },
      };
      if (/value\s*>\s*/.test(rule) || /value\s*<\s*/.test(rule)) {
        errors['eavRange'] = { message: validation.message, rule };
      }
      return errors;
    };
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
        if (fieldDef?.type === 'number' && typeof value === 'string' && value.trim() !== '') {
          const n = Number(value);
          return Number.isNaN(n) ? value : n;
        }
        if (fieldDef?.type === 'checkbox') {
          return Boolean(value);
        }
      }
      return value as EngineValue;
    }
    if (Array.isArray(value)) {
      return value as EngineValue;
    }
    return String(value);
  }

  private revalidateAllControls(): void {
    const group = this.formSignal();
    if (!group) return;
    Object.values(group.controls).forEach((ctrl) => {
      ctrl.updateValueAndValidity({ onlySelf: true, emitEvent: false });
    });
    group.updateValueAndValidity({ emitEvent: false });
  }

  private syncToEngine(values: Record<string, unknown>): void {
    this.isSyncing = true;
    try {
      let didDispatch = false;
      this.engineService.batch((dispatch) => {
        Object.entries(values).forEach(([safeKey, value]) => {
          const path = this.safeKeyToCanonical.get(safeKey);
          if (!path) return;

          const engineVal = this.coerceEngineValue(path, value);
          if (!Object.is(this.engineService.getValue(path), engineVal)) {
            didDispatch = true;
            dispatch({
              type: 'SET_VALUE',
              path,
              payload: engineVal,
            });
          }
        });
      });
      if (didDispatch) {
        this.revalidateAllControls();
      }
    } finally {
      this.isSyncing = false;
    }
  }

  private syncFromEngine(): void {
    if (!this.formSignal() || !this.uiSchema) return;
    this.isSyncing = true;
    try {
      this.safeKeyToCanonical.clear();
      this.canonicalToSafeKey.clear();
      const nextControls = this.buildControls(this.uiSchema);

      this.applyControlDiff(nextControls);

      const group = this.formSignal();
      this.safeKeyToCanonical.forEach((path, safeKey) => {
        const control = group?.get(safeKey);
        if (control) {
          const engineVal = this.engineService.getValue(path);
          if (engineVal !== undefined && engineVal !== control.value) {
            control.setValue(engineVal, { emitEvent: false });
          }
        }
      });
      this.revalidateAllControls();
    } finally {
      this.isSyncing = false;
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
